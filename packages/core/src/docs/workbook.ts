import {
  ATTRIBUTES,
  attribute,
  CELLS,
  columnNumber,
  decode,
  itemText,
  ROWS,
  SHEET_DATA,
  unpack,
} from './xlsx.js';

export interface WorkbookRow {
  /** As Excel numbers it, from 1. */
  number: number;
  /** The text of each cell from column A; `''` for none. */
  cells: string[];
}

export interface WorkbookSheet {
  name: string;
  rows: WorkbookRow[];
}

export type WorkbookRead =
  | { ok: true; sheets: WorkbookSheet[] }
  | { ok: false; problem: 'not-xlsx' | 'too-large' };

/** The last column Excel has: a file naming one past it is not Excel's. */
const COLUMN_LIMIT = 16_384;

/** What Excel writes as `_x000D_`. */
const unescaped = (text: string): string =>
  text
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/\r\n?/g, '\n');

/** The sheets of an `.xlsx` file as text (`docs/specs/dictionary-import.md` FR-01): a formula's last result, a number as written short. */
export function readWorkbook(file: Uint8Array): WorkbookRead {
  const opened = unpack(file);
  if (!opened.ok) return opened;
  const { read, workbook, relations } = opened;
  const shared = relations.find(({ type }) => type === 'sharedStrings');
  const strings = [
    ...(shared === undefined ? '' : (read(shared.target) ?? '')).matchAll(
      /<si(?:\s[^>]*)?(?:\/>|>([^]*?)<\/si>)/g,
    ),
  ].map(([, inside]) => unescaped(itemText(inside ?? '')));

  const textOf = (type: string | undefined, inside: string): string => {
    if (type === 'inlineStr') return unescaped(itemText(inside));
    const value = /<v(?:\s[^>]*)?>([^]*?)<\/v>/.exec(inside)?.[1];
    if (value === undefined || type === 'e') return '';
    const text = decode(value);
    if (type === 's') return strings[Number(text)] ?? '';
    if (type === 'str') return unescaped(text);
    if (type === 'b') return text.trim() === '1' ? 'TRUE' : 'FALSE';
    const number = Number(text);
    return text.trim() === '' || Number.isNaN(number) ? text : String(number);
  };

  const sheets: WorkbookSheet[] = [];
  for (const [tag] of workbook.matchAll(
    new RegExp(`<sheet\\s${ATTRIBUTES}>`, 'g'),
  )) {
    const relation = relations.find(
      ({ id, type }) => type === 'worksheet' && id === attribute(tag, 'r:id'),
    );
    const xml = relation === undefined ? undefined : read(relation.target);
    if (xml === undefined) continue;
    const rows: WorkbookRow[] = [];
    let number = 0;
    for (const [, attributes, inside] of (
      SHEET_DATA.exec(xml)?.[2] ?? ''
    ).matchAll(ROWS)) {
      number = Number(attribute(attributes!, 'r') ?? number + 1);
      const cells: string[] = [];
      let column = 0;
      for (const [, own, content = ''] of (inside ?? '').matchAll(CELLS)) {
        const letters = /^[A-Z]+/.exec(attribute(own!, 'r') ?? '')?.[0];
        column = letters === undefined ? column + 1 : columnNumber(letters);
        if (column > COLUMN_LIMIT) break;
        const text = textOf(attribute(own!, 't'), content);
        if (text === '') continue;
        while (cells.length < column - 1) cells.push('');
        cells[column - 1] = text;
      }
      if (cells.length > 0) rows.push({ number, cells });
    }
    sheets.push({ name: attribute(tag, 'name') ?? '', rows });
  }
  return { ok: true, sheets };
}
