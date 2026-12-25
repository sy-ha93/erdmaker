import { strToU8, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import { exampleFileSystem } from '../testing/example.js';
import { exportDocs } from './export.js';
import { docsTemplate } from './template.js';
import { readWorkbook } from './workbook.js';

/** `docs/specs/dictionary-import.md` FR-01. */

/** A workbook as Excel writes it: shared strings, formulas, gaps. */
const excel = (sheet: string, strings = '') =>
  zipSync({
    '_rels/.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="http://x/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ),
    'xl/workbook.xml': strToU8(
      '<workbook><sheets><sheet name="단어 &amp; 용어" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="rId1" Type="http://x/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://x/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    ),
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
