import { strToU8, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import { exampleFileSystem } from '../testing/example.js';
import { exportDocs } from './export.js';
import { docsTemplate } from './template.js';
import { readWorkbook } from './workbook.js';

/** `docs/specs/dictionary-import.md` FR-01. */

/** A workbook as Excel writes it: shared strings, formulas, gaps. */
const excel = (
  sheet: string,
  strings = '',
  { styles = '', workbook = '', state = '' } = {},
) =>
  zipSync({
    '_rels/.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="http://x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      `<workbook>${workbook}<sheets><sheet name="단어 &amp; 용어" sheetId="1"${state} r:id="rId1"/></sheets></workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="http://x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://x/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="http://x/styles" Target="styles.xml"/></Relationships>',
    ),
    'xl/styles.xml': strToU8(`<styleSheet>${styles}</styleSheet>`),
    'xl/sharedStrings.xml': strToU8(`<sst>${strings}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(
      `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
    ),
  });

const rowsOf = (file: Uint8Array) => {
  const read = readWorkbook(file);
  if (!read.ok) throw new Error(read.problem);
  return read.sheets;
};

describe('readWorkbook', () => {
  test('shared, inline and formula text, numbers, booleans, gaps and row numbers', () => {
    const file = excel(
      '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3"><v>0.10000000000000001</v></c><c r="D3" t="b"><v>1</v></c></row>' +
        '<row r="4"><c r="B4" s="2"/></row>' +
        '<row r="7"><c r="A7" t="str"><f>B1&amp;"x"</f><v>고객x</v></c><c r="B7" t="inlineStr"><is><t>줄_x000D_\n둘</t></is></c><c r="C7" t="e"><v>#REF!</v></c></row>',
      '<si><t>없음</t></si><si><r><t>고</t></r><r><t xml:space="preserve">객 </t></r><rPh sb="0" eb="1"><t>x</t></rPh></si>',
    );
    expect(rowsOf(file)).toEqual([
      {
        name: '단어 & 용어',
        rows: [
          { number: 3, cells: ['고객 ', '', '0.1', 'TRUE'] },
          { number: 7, cells: ['고객x', '줄\n둘'] },
        ],
      },
    ]);
  });

  test('a date is its text, not the number of its day; other formats stay numbers', () => {
    const styles =
      '<numFmts><numFmt numFmtId="164" formatCode="yyyy&quot;년&quot; m&quot;월&quot;"/><numFmt numFmtId="165" formatCode="[Red]0.00&quot;d&quot;"/></numFmts>' +
      '<cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="22"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="20"/></cellXfs>';
    const cells = [
      [1, '45292'],
      [2, '45292.5'],
      [3, '45292'],
      [4, '45292'],
      [5, '0.375'],
      [0, '45292'],
      [1, '1'],
    ].map(([style, value]) => `<c s="${style}"><v>${value}</v></c>`);
    const row = `<row r="1">${cells.join('')}</row>`;
    expect(rowsOf(excel(row, '', { styles }))[0]!.rows[0]!.cells).toEqual([
      '2024-01-01',
      '2024-01-01 12:00:00',
      '2024-01-01',
      '45292',
      '09:00:00',
      '45292',
      '1900-01-01',
    ]);
    const from1904 = rowsOf(
      excel('<row><c s="1"><v>43830</v></c></row>', '', {
        styles,
        workbook: '<workbookPr date1904="1"/>',
      }),
    );
    expect(from1904[0]!.rows[0]!.cells).toEqual(['2024-01-01']);
  });

  test('hours past a day and parts of a second', () => {
    const styles =
      '<numFmts><numFmt numFmtId="164" formatCode="[h]:mm"/><numFmt numFmtId="165" formatCode="hh:mm:ss.000"/><numFmt numFmtId="166" formatCode="[m]"/></numFmts><cellXfs><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs>';
    const row = `<row r="1"><c s="0"><v>1.5</v></c><c s="1"><v>${0.5 + 0.75 / 86_400}</v></c><c s="2"><v>1.5</v></c></row>`;
    expect(rowsOf(excel(row, '', { styles }))[0]!.rows[0]!.cells).toEqual([
      '36:00:00',
      '12:00:00.750',
      '36:00:00',
    ]);
  });

  test('a hidden sheet says so, and an empty run of a cell adds nothing', () => {
    const [sheet] = rowsOf(
      excel(
        '<row><c t="s"><v>0</v></c></row>',
        '<si><r><t xml:space="preserve"/></r><r><t>본문</t></r></si>',
        { state: ' state="hidden"' },
      ),
    );
    expect(sheet).toMatchObject({ hidden: true, rows: [{ cells: ['본문'] }] });
  });

  test('what is not a workbook', () => {
    expect(readWorkbook(strToU8('단어명,약어'))).toEqual({
      ok: false,
      problem: 'not-xlsx',
    });
    expect(readWorkbook(zipSync({ a: strToU8('a') }))).toEqual({
      ok: false,
      problem: 'not-xlsx',
    });
  });

  test('the dictionary sheets of an export are read back', async () => {
    const { model } = await loadModel(exampleFileSystem(), '');
    const { bytes, problems } = exportDocs(model, {
      template: docsTemplate('dictionary'),
    });
    expect(problems).toEqual([]);
    const sheets = rowsOf(bytes!);
    expect(sheets.map(({ name }) => name)).toEqual([
      '용어사전',
      '단어',
      '도메인',
    ]);
    const words = model.dictionaries.flatMap(({ data }) => data.words ?? []);
    expect(
      sheets[1]!.rows.filter(({ number }) => number > 4).map((r) => r.cells[1]),
    ).toEqual(words.map(({ name }) => name));
  });
});
