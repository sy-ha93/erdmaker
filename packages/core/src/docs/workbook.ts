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
  /** Not shown in Excel. */
  hidden?: true;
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

/** What a number format shows of a serial number: its day, its time, or both. */
type DateParts = {
  day: boolean;
  time: boolean;
  /** Hours counted on past a day (`[h]`). */
  elapsed?: boolean;
  /** Digits after the second. */
  digits?: number;
};

/** Which of Excel's own formats, by id, are dates. */
function builtInDate(id: number): DateParts | undefined {
  if (id === 22) return { day: true, time: true };
  if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) {
    return { day: false, time: true, elapsed: id === 46 };
  }
  if (
    (id >= 14 && id <= 17) ||
    (id >= 27 && id <= 36) ||
    (id >= 50 && id <= 58)
  ) {
    return { day: true, time: false };
  }
  return undefined;
}

function customDate(code: string): DateParts | undefined {
  // Its first section, without quoted texts, colors and escaped letters.
  const plain = code
    .replace(/"[^"]*"|\\.|_.|\*./g, '')
    .replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '')
    .split(';')[0]!;
  if (/general/i.test(plain)) return undefined;
  const elapsed = /\[[hms]+\]/i.test(plain);
  // `m` is a month without hours or seconds, and never beside a count of them.
  const day =
    /[yd]/i.test(plain) || (!elapsed && /^[^hs]*m[^hs]*$/i.test(plain));
  const time = elapsed || /[hs]/i.test(plain);
  if (!day && !time) return undefined;
  return {
    day,
    time,
    elapsed,
    digits: Math.min(/s\]?\.(0+)/i.exec(plain)?.[1]!.length ?? 0, 3),
  };
}

/** By the number of a cell's style, how a date in it is shown. */
function dateStyles(styles: string): (DateParts | undefined)[] {
  const codes = new Map<number, string>();
  for (const [tag] of styles.matchAll(
    new RegExp(`<numFmt\\s${ATTRIBUTES}>`, 'g'),
  )) {
    codes.set(
      Number(attribute(tag, 'numFmtId')),
      attribute(tag, 'formatCode') ?? '',
    );
  }
  const own = /<cellXfs\b[^]*?<\/cellXfs>/.exec(styles)?.[0] ?? '';
  return [...own.matchAll(new RegExp(`<xf\\s${ATTRIBUTES}>`, 'g'))].map(
    ([tag]) => {
      const id = Number(attribute(tag, 'numFmtId') ?? 0);
      const code = codes.get(id);
      return code === undefined ? builtInDate(id) : customDate(code);
    },
  );
}

/** `2024-01-01`, `09:30:00` or both, of a serial number of days. */
function dateText(
  serial: number,
  { day, time, elapsed = false, digits = 0 }: DateParts,
  from1904: boolean,
): string | undefined {
  if (serial < 0 || serial > 2_958_466) return undefined;
  // Excel's 1900 has a February 29th.
  const days = from1904 ? serial + 1462 : serial < 60 ? serial + 1 : serial;
  const unit = 1000 / 10 ** digits;
  const rounded = (count: number) =>
    Math.round((count * 86_400_000) / unit) * unit;
  const at = new Date(rounded(days - 25_569));
  const [date, rest] = at.toISOString().split('T');
  const clock = rest!.slice(0, digits === 0 ? 8 : 9 + digits);
  if (elapsed && !day) {
    const hours = Math.floor(rounded(serial) / 3_600_000);
    return `${String(hours).padStart(2, '0')}${clock.slice(2)}`;
  }
  if (!day) return clock;
  return time || !/^[0:.]*$/.test(clock) ? `${date} ${clock}` : date;
}

/** The sheets of an `.xlsx` file as text (`docs/specs/dictionary-import.md` FR-01): a formula's last result, a number as written short, a date as `2024-01-01`. */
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

  const styles = relations.find(({ type }) => type === 'styles');
  const dates = dateStyles(
    styles === undefined ? '' : (read(styles.target) ?? ''),
  );
  const from1904 = /<workbookPr\b[^>]*\sdate1904\s*=\s*["'](?:1|true)["']/.test(
    workbook,
  );

  const textOf = (
    type: string | undefined,
    inside: string,
    style: string | undefined,
  ): string => {
    if (type === 'inlineStr') return unescaped(itemText(inside));
    const value = /<v(?:\s[^>]*)?>([^]*?)<\/v>/.exec(inside)?.[1];
    if (value === undefined || type === 'e') return '';
    const text = decode(value);
    if (type === 's') return strings[Number(text)] ?? '';
    if (type === 'str') return unescaped(text);
    if (type === 'b') return text.trim() === '1' ? 'TRUE' : 'FALSE';
    const number = Number(text);
    if (text.trim() === '' || Number.isNaN(number)) return text;
    const date = dates[Number(style ?? 0)];
    return (date && dateText(number, date, from1904)) ?? String(number);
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
        const text = textOf(
          attribute(own!, 't'),
          content,
          attribute(own!, 's'),
        );
        if (text === '') continue;
        while (cells.length < column - 1) cells.push('');
        cells[column - 1] = text;
      }
      if (cells.length > 0) rows.push({ number, cells });
    }
    const state = attribute(tag, 'state');
    sheets.push({
      name: attribute(tag, 'name') ?? '',
      rows,
      ...(state === 'hidden' || state === 'veryHidden'
        ? { hidden: true as const }
        : {}),
    });
  }
  return { ok: true, sheets };
}
