import { strToU8 } from 'fflate';
import { columnName, escapeXml, pack } from './xlsx.js';

interface Column {
  head: string;
  width: number;
  /** What stands in the repeated row. */
  text: string;
  centered?: true;
}

interface SheetPlan {
  name: string;
  /** Under the title. */
  about: string;
  columns: Column[];
}

const col = (head: string, width: number, text: string): Column => ({
  head,
  width,
  text,
});
const mid = (head: string, width: number, text: string): Column => ({
  ...col(head, width, text),
  centered: true,
});

/** The sheets of the built-in template: the four documents, the last in three parts. */
const SHEETS: readonly SheetPlan[] = [
  {
    name: '테이블 정의서',
    about: '테이블 {{model.tables}}개',
    columns: [
      mid('No', 6, '{{table.no}}'),
      col('주제영역', 18, '{{table.areas}}'),
      col('스키마', 14, '{{table.schema}}'),
      col('테이블명', 30, '{{table.physicalName}}'),
      col('논리명', 24, '{{table.name}}'),
      mid('컬럼 수', 9, '{{table.columns}}'),
      col('정의', 50, '{{table.definition}}'),
      col('비고', 30, '{{table.note}}'),
    ],
  },
  {
    name: '컬럼 정의서',
    about:
      '테이블 {{model.tables}}개, 컬럼 {{model.columns}}개 · {{model.dbms}}',
    columns: [
      mid('No', 7, '{{column.no}}'),
      col('스키마', 12, '{{table.schema}}'),
      col('테이블명', 26, '{{table.physicalName}}'),
      col('테이블 논리명', 20, '{{table.name}}'),
      mid('순번', 6, '{{column.order}}'),
      col('컬럼명', 26, '{{column.physicalName}}'),
      col('논리명', 22, '{{column.name}}'),
      col('데이터 타입', 20, '{{column.physicalType}}'),
      mid('NULL', 7, '{{column.null}}'),
      mid('키', 9, '{{column.key}}'),
      col('참조', 28, '{{column.references}}'),
      col('기본값', 18, '{{column.default}}'),
      col('도메인', 14, '{{column.domain}}'),
      col('유효값', 24, '{{column.validValues}}'),
      col('정의', 40, '{{column.definition}}'),
      col('비고', 24, '{{column.note}}'),
    ],
  },
  {
    name: '인덱스 정의서',
    about: '인덱스 {{model.indexes}}개',
    columns: [
      mid('No', 6, '{{index.no}}'),
      col('스키마', 14, '{{table.schema}}'),
      col('테이블명', 28, '{{table.physicalName}}'),
      col('테이블 논리명', 22, '{{table.name}}'),
      col('인덱스명', 34, '{{index.physicalName}}'),
      mid('유일', 7, '{{index.unique}}'),
      col('컬럼', 40, '{{index.columns}}'),
      col('컬럼 논리명', 36, '{{index.names}}'),
    ],
  },
  {
    name: '엔터티 정의서',
    about: '엔터티 {{model.entities}}개',
    columns: [
      mid('No', 6, '{{entity.no}}'),
      col('주제영역', 18, '{{entity.areas}}'),
      col('엔터티명', 24, '{{entity.name}}'),
      col('정의', 50, '{{entity.definition}}'),
      col('식별자', 24, '{{entity.identifier}}'),
      mid('속성 수', 9, '{{entity.attributes}}'),
      col('상위 엔터티', 24, '{{entity.parents}}'),
      col('하위 엔터티', 24, '{{entity.children}}'),
      col('테이블명', 28, '{{entity.physicalName}}'),
      col('비고', 30, '{{entity.note}}'),
    ],
  },
  {
    name: '용어사전',
    about: '용어 {{model.terms}}개',
    columns: [
      mid('No', 6, '{{term.no}}'),
      col('용어명', 24, '{{term.name}}'),
      col('물리명', 26, '{{term.physicalName}}'),
      col('단어 조합', 26, '{{term.words}}'),
      col('도메인', 16, '{{term.domain}}'),
      col('타입', 18, '{{term.type}}'),
      col('동의어', 20, '{{term.synonyms}}'),
      col('정의', 50, '{{term.definition}}'),
    ],
  },
  {
    name: '단어',
    about: '단어 {{model.words}}개',
    columns: [
      mid('No', 6, '{{word.no}}'),
      col('단어명', 20, '{{word.name}}'),
      col('영문명', 24, '{{word.englishName}}'),
      col('약어', 14, '{{word.abbreviation}}'),
      mid('분류어', 9, '{{word.classifier}}'),
      col('동의어', 20, '{{word.synonyms}}'),
      col('금칙어', 20, '{{word.forbiddenWords}}'),
      col('정의', 50, '{{word.definition}}'),
    ],
  },
  {
    name: '도메인',
    about: '도메인 {{model.domains}}개',
    columns: [
      mid('No', 6, '{{domain.no}}'),
      col('도메인명', 20, '{{domain.name}}'),
      col('분류', 14, '{{domain.category}}'),
      col('타입', 18, '{{domain.type}}'),
      col('물리 타입', 28, '{{domain.physicalTypes}}'),
      col('기본값', 16, '{{domain.default}}'),
      col('유효값', 30, '{{domain.validValues}}'),
      col('정의', 50, '{{domain.definition}}'),
    ],
  },
];

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOCUMENT =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';

/** The row of the heads; the repeated one is the next. */
const HEAD = 4;

/** The cell formats of `styles.xml`, by their place. */
const STYLE = { title: 1, about: 2, head: 3, text: 4, centered: 5 };

const font = (size: number, extra = '') =>
  `<font>${extra}<sz val="${size}"/><name val="맑은 고딕"/><family val="2"/></font>`;
const edge = (side: string) =>
  `<${side} style="thin"><color rgb="FFBFC7D5"/></${side}>`;
const format = (
  fontId: number,
  fillId: number,
  borderId: number,
  alignment: string,
) =>
  `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${alignment}/></xf>`;

const STYLES =
  `${XML}<styleSheet xmlns="${MAIN}">` +
  `<fonts count="4">${font(10)}${font(16, '<b/>')}${font(10, '<b/>')}${font(9)}</fonts>` +
  `<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>` +
  `<fill><patternFill patternType="solid"><fgColor rgb="FFE9EFFB"/><bgColor indexed="64"/></patternFill></fill></fills>` +
  `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
  `<border>${['left', 'right', 'top', 'bottom'].map(edge).join('')}<diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  format(1, 0, 0, 'vertical="center"') +
  format(3, 0, 0, 'vertical="center"') +
  format(2, 2, 1, 'horizontal="center" vertical="center" wrapText="1"') +
  format(0, 0, 1, 'vertical="top" wrapText="1"') +
  format(0, 0, 1, 'horizontal="center" vertical="top"') +
  `</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const cell = (ref: string, style: number, text: string): string =>
  `<c r="${ref}" s="${style}" t="inlineStr"><is><t>${escapeXml(text)}</t></is></c>`;

function sheetXml({ name, about, columns }: SheetPlan, first: boolean): string {
  const last = columnName(columns.length);
  const cells = (row: number, one: (column: Column) => [number, string]) =>
    columns
      .map((column, k) => cell(`${columnName(k + 1)}${row}`, ...one(column)))
      .join('');
  const widths = columns
    .map(
      ({ width }, k) =>
        `<col min="${k + 1}" max="${k + 1}" width="${width}" customWidth="1"/>`,
    )
    .join('');
  return (
    `${XML}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView showGridLines="0"${first ? ' tabSelected="1"' : ''} workbookViewId="0">` +
    `<pane ySplit="${HEAD}" topLeftCell="A${HEAD + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/><cols>${widths}</cols><sheetData>` +
    `<row r="1" ht="30" customHeight="1">${cell('A1', STYLE.title, name)}</row>` +
    `<row r="2">${cell('A2', STYLE.about, `{{model.name}} · ${about} {{model.date}}`)}</row>` +
    `<row r="${HEAD}" ht="24" customHeight="1">${cells(HEAD, ({ head }) => [STYLE.head, head])}</row>` +
    `<row r="${HEAD + 1}">${cells(HEAD + 1, ({ text, centered }) => [centered ? STYLE.centered : STYLE.text, text])}</row>` +
    `</sheetData><autoFilter ref="A${HEAD}:${last}${HEAD + 1}"/>` +
    `<mergeCells count="2"><mergeCell ref="A1:${last}1"/><mergeCell ref="A2:${last}2"/></mergeCells>` +
    `<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>` +
    `<pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/>` +
    `<headerFooter><oddFooter>&amp;C&amp;P / &amp;N</oddFooter></headerFooter></worksheet>`
  );
}

/** The parts of the built-in template. */
function parts(sheets: readonly SheetPlan[]): Record<string, string> {
  const relation = (id: number | string, type: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${DOCUMENT}/${type}" Target="${target}"/>`;
  const relations = (inside: string) =>
    `${XML}<Relationships xmlns="${PACKAGE}/relationships">${inside}</Relationships>`;
  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const override = (path: string, type: string) =>
    `<Override PartName="/xl/${path}" ContentType="${TYPE}.${type}+xml"/>`;
  const names = sheets
    .map(({ name, columns }, k) => {
      const last = columnName(columns.length);
      return (
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${k}" hidden="1">'${name}'!$A$${HEAD}:$${last}$${HEAD + 1}</definedName>` +
        `<definedName name="_xlnm.Print_Titles" localSheetId="${k}">'${name}'!$${HEAD}:$${HEAD}</definedName>`
      );
    })
    .join('');
  const out: Record<string, string> = {
    '[Content_Types].xml':
      `${XML}<Types xmlns="${PACKAGE}/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      override('workbook.xml', 'sheet.main') +
      override('styles.xml', 'styles') +
      sheets
        .map((_, k) => override(`worksheets/sheet${k + 1}.xml`, 'worksheet'))
        .join('') +
      `</Types>`,
    '_rels/.rels': relations(relation(1, 'officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml':
      `${XML}<workbook xmlns="${MAIN}" xmlns:r="${DOCUMENT}"><bookViews><workbookView/></bookViews><sheets>` +
      sheets
        .map(
          ({ name }, k) =>
            `<sheet name="${name}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`,
        )
        .join('') +
      `</sheets><definedNames>${names}</definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': relations(
      sheets
        .map((_, k) =>
          relation(k + 1, 'worksheet', `worksheets/sheet${k + 1}.xml`),
        )
        .join('') + relation(sheets.length + 1, 'styles', 'styles.xml'),
    ),
    'xl/styles.xml': STYLES,
  };
  sheets.forEach((sheet, k) => {
    out[`xl/worksheets/sheet${k + 1}.xml`] = sheetXml(sheet, k === 0);
  });
  return out;
}

/** The sheets of the dictionary: what an import reads back. */
const DICTIONARY = new Set(['용어사전', '단어', '도메인']);

/**
 * The built-in template as an `.xlsx` file, to change and give to
 * `exportDocs`: every sheet, or those of the dictionary alone.
 */
export const docsTemplate = (
  sheets: 'all' | 'dictionary' = 'all',
): Uint8Array =>
  pack(
    Object.fromEntries(
      Object.entries(
        parts(
          sheets === 'all'
            ? SHEETS
            : SHEETS.filter(({ name }) => DICTIONARY.has(name)),
        ),
      ).map(([path, xml]) => [path, strToU8(xml)]),
    ),
  );
