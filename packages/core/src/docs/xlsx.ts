import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

/** The value of a field: a number stands as a number in its cell. */
export type Value = string | number;

/** One item of a list; its fields as `table.name`, those of what it is in included. */
export type Row = ReadonlyMap<string, Value>;

/** What a template's `{{…}}` may name. */
export interface TemplateData {
  /** The fields that repeat nothing: `model.name`. */
  single: Row;
  /** By the first word of their fields. `within` are the words of what an item is in. */
  lists: ReadonlyMap<
    string,
    {
      within: readonly string[];
      fields: ReadonlySet<string>;
      rows: readonly Row[];
    }
  >;
}

export interface TemplateProblem {
  message: string;
  sheet?: string;
  /** `B5`. */
  cell?: string;
}

/** The most text Excel holds in a cell. */
const CELL_LIMIT = 32_767;
const ROW_LIMIT = 1_048_576;
/** The most a template may unpack to. */
const UNPACKED_LIMIT = 256 * 1024 * 1024;

const PLACEHOLDER = /\{\{\s*([^{}]*?)\s*\}\}/g;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

export const decode = (text: string): string =>
  text.replace(
    /&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g,
    (all, hex, dec, name) => {
      if (name !== undefined)
        return ENTITIES[name as string] ?? (all as string);
      const point =
        hex === undefined ? Number(dec) : parseInt(hex as string, 16);
      return point <= 0x10ffff ? String.fromCodePoint(point) : '';
    },
  );

export const escapeXml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** `text` as a cell's: what XML or Excel would read otherwise written `_xHHHH_`. */
function cellText(text: string): string {
  let kept = text.replace(/\r\n?/g, '\n');
  if (kept.length > CELL_LIMIT) {
    kept = `${kept.slice(0, CELL_LIMIT - 1).replace(/[\ud800-\udbff]$/, '')}…`;
  }
  return escapeXml(
    kept.replace(
      // eslint-disable-next-line no-control-regex
      /_(?=x[0-9a-fA-F]{4}_)|[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Cs}/gu,
      (char) =>
        `_x${char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`,
    ),
  );
}

export const ATTRIBUTES = `(?:[^>"']|"[^"]*"|'[^']*')*?`;

export const attribute = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(
    tag,
  );
  return found === null ? undefined : decode(found[1] ?? found[2]!);
};

/** The attributes of `tag` without the ones named. */
const without = (attributes: string, ...names: string[]): string =>
  names.reduce(
    (text, name) =>
      text.replace(new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`), ''),
    attributes,
  );

/** The text of a string item: its runs joined, the reading aids left out. */
export function itemText(xml: string): string {
  let text = '';
  const plain = xml.replace(/<rPh\b[^]*?<\/rPh>/g, '');
  for (const [, inside] of plain.matchAll(
    /<t(?:\s[^>]*)?(?<!\/)>([^]*?)<\/t>/g,
  )) {
    text += decode(inside!);
  }
  return text;
}

/** A piece of a cell's text with its own font: `properties` is its `<rPr>`, or `''`. */
interface Run {
  properties: string;
  text: string;
}

/** A string item: its text, and its runs when one has a font of its own. */
interface Item {
  text: string;
  runs?: Run[];
}

function itemOf(xml: string): Item {
  const text = itemText(xml);
  const runs = [
    ...xml
      .replace(/<rPh\b[^]*?<\/rPh>/g, '')
      .matchAll(/<r(?:\s[^>]*)?>([^]*?)<\/r>/g),
  ].map(([, inside]) => ({
    properties: /<rPr\b[^]*?<\/rPr>/.exec(inside!)?.[0] ?? '',
    text: itemText(inside!),
  }));
  return runs.some(({ properties }) => properties !== '')
    ? { text, runs }
    : { text };
}

/** `runs` with each `{{…}}` filled, its value in the font its first letter has. */
function filledRuns(
  runs: readonly Run[],
  valueOf: (field: string) => Value,
): Run[] {
  const whole = runs.map(({ text }) => text).join('');
  const found = [...whole.matchAll(PLACEHOLDER)];
  let at = 0;
  return runs.map(({ properties, text }) => {
    const end = at + text.length;
    let filled = '';
    for (const match of found) {
      const from = match.index;
      const to = from + match[0].length;
      if (to <= at || from >= end) continue;
      if (from >= at) {
        filled += whole.slice(at, from) + String(valueOf(match[1]!));
      }
      at = Math.min(to, end);
    }
    filled += whole.slice(at, end);
    at = end;
    return { properties, text: filled };
  });
}

/** `runs` within what a cell may hold, an … at the end when cut. */
function cutRuns(runs: Run[]): Run[] {
  if (runs.reduce((sum, { text }) => sum + text.length, 0) <= CELL_LIMIT) {
    return runs;
  }
  let left = CELL_LIMIT - 1;
  const kept: Run[] = [];
  for (const { properties, text } of runs) {
    if (text.length >= left) {
      const end = text.slice(0, left).replace(/[\ud800-\udbff]$/, '');
      kept.push({ properties, text: `${end}…` });
      break;
    }
    kept.push({ properties, text });
    left -= text.length;
  }
  return kept;
}

interface Cell {
  column: string;
  attributes: string;
  inside: string;
  /** The text, when it has a `{{…}}`. */
  template?: string;
  /** The template's runs, when they have fonts of their own. */
  runs?: Run[];
  formula?: string;
}

interface SheetRow {
  number: number;
  attributes: string;
  cells: Cell[];
}

/** Rows of the template that stand once for each item of a list. */
interface Block {
  start: number;
  height: number;
  root: string;
  rows: readonly Row[];
}

interface Sheet {
  name: string;
  path: string;
  before: string;
  after: string;
  rows: SheetRow[];
  blocks: Block[];
}

/** How often a block stands: once, empty, for a list with nothing in it. */
const times = (block: Block): number => Math.max(block.rows.length, 1);

const blockOf = (sheet: Sheet, row: number): Block | undefined =>
  sheet.blocks.find(
    ({ start, height }) => row >= start && row < start + height,
  );

/** Where the template's `row` goes: in the first or the last of its block, or in `instance`. */
function moved(sheet: Sheet, row: number, which: 'first' | 'last' | number) {
  let shift = 0;
  for (const block of sheet.blocks) {
    if (row < block.start) break;
    if (row < block.start + block.height) {
      const instance =
        which === 'first' ? 0 : which === 'last' ? times(block) - 1 : which;
      return row + shift + instance * block.height;
    }
    shift += (times(block) - 1) * block.height;
  }
  return row + shift;
}

const CELL = /^(\$?[A-Z]{1,3}\$?)(\d+)$/;

/** `A5:C6` of the template as the filled sheet has it; what is no such range stays. */
function movedRange(sheet: Sheet, ref: string): string {
  const [from, to = from] = ref.split(':');
  const start = CELL.exec(from!);
  const end = CELL.exec(to!);
  if (start === null || end === null) return ref;
  const first = `${start[1]}${moved(sheet, Number(start[2]), 'first')}`;
  const last = `${end[1]}${moved(sheet, Number(end[2]), 'last')}`;
  return first === last && !ref.includes(':') ? first : `${first}:${last}`;
}

// A `[…]` is a column of a table or another workbook, whatever it is named.
const REFERENCE =
  /\[(?:'.|[^[\]']|\[(?:'.|[^[\]'])*\])*\]|(?<![\p{L}\p{N}_.$!'\]])((?:'(?:[^']|'')+'|[\p{L}_][\p{L}\p{N}_.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\p{L}\p{N}_(!.])/gu;

/**
 * A formula with the cells it names where they went. One in a repeated row
 * keeps to its own item (`at`); any other takes all of a list.
 */
function movedFormula(
  sheets: readonly Sheet[],
  own: Sheet | undefined,
  formula: string,
  at?: { block: Block; instance: number },
): string {
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, k) =>
      k % 2 === 1
        ? part
        : part.replace(
            REFERENCE,
            (
              all: string,
              prefix: string | undefined,
              from?: string,
              to?: string,
            ) => {
              if (from === undefined) return all;
              const name = prefix
                ?.slice(0, -1)
                .replace(/^'([^]*)'$/, '$1')
                .replaceAll("''", "'");
              const sheet =
                name === undefined
                  ? own
                  : sheets.find((one) => one.name === name);
              if (sheet === undefined) return all;
              const inBlock = (ref: string) =>
                at !== undefined &&
                sheet === own &&
                blockOf(sheet, Number(CELL.exec(ref)![2])) === at.block;
              const cell = (ref: string, which: 'first' | 'last') => {
                const [, column, row] = CELL.exec(ref)!;
                return `${column}${moved(sheet, Number(row), inBlock(ref) ? at!.instance : which)}`;
              };
              // A single cell of a block, from outside it, is its first.
              return `${prefix ?? ''}${cell(from, 'first')}${to === undefined ? '' : `:${cell(to, 'last')}`}`;
            },
          ),
    )
    .join('');
}

const directory = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** The parts `path` points at: id, type and path in the package. */
export function relationsOf(
  read: (path: string) => string | undefined,
  path: string,
): { id: string; type: string; target: string }[] {
  const dir = directory(path);
  const xml = read(`${dir}_rels/${path.slice(dir.length)}.rels`) ?? '';
  return [
    ...xml.matchAll(new RegExp(`<Relationship\\b${ATTRIBUTES}>`, 'g')),
  ].map(([tag]) => {
    const names: string[] = [];
    const target = attribute(tag, 'Target') ?? '';
    const full = target.startsWith('/') ? target.slice(1) : dir + target;
    for (const name of full.split('/')) {
      if (name === '..') names.pop();
      else if (name !== '.') names.push(name);
    }
    return {
      id: attribute(tag, 'Id') ?? '',
      type: attribute(tag, 'Type')?.split('/').at(-1) ?? '',
      target: names.join('/'),
    };
  });
}

export const SHEET_DATA = new RegExp(
  `^([^]*?)<sheetData(?:\\s${ATTRIBUTES})?(?:/>|>([^]*?)</sheetData>)([^]*)$`,
);
export const ROWS = new RegExp(
  `<row\\b(${ATTRIBUTES})(?:/>|>([^]*?)</row>)`,
  'g',
);
export const CELLS = new RegExp(`<c\\b(${ATTRIBUTES})(?:/>|>([^]*?)</c>)`, 'g');
const FORMULA = new RegExp(`<f\\b(${ATTRIBUTES})(?:/>|>([^]*?)</f>)`);

/** `A` for 1. */
export function columnName(number: number): string {
  let name = '';
  for (let left = number; left > 0; left = Math.floor((left - 1) / 26)) {
    name = String.fromCharCode(65 + ((left - 1) % 26)) + name;
  }
  return name;
}

export function columnNumber(name: string): number {
  let number = 0;
  for (const letter of name) number = number * 26 + letter.charCodeAt(0) - 64;
  return number;
}

class Template {
  readonly problems: TemplateProblem[] = [];
  readonly sheets: Sheet[] = [];
  private placeholders = 0;

  constructor(
    private readonly data: TemplateData,
    private readonly strings: readonly Item[],
  ) {}

  private problem(message: string, sheet: string, cell?: string) {
    this.problems.push({
      message,
      sheet,
      ...(cell === undefined ? {} : { cell }),
    });
  }

  sheet(name: string, path: string, xml: string) {
    const parts = SHEET_DATA.exec(xml);
    if (parts === null) {
      this.problem('the sheet cannot be read', name);
      return;
    }
    const sheet: Sheet = {
      name,
      path,
      before: parts[1]!,
      after: parts[3]!,
      rows: [],
      blocks: [],
    };
    let number = 0;
    for (const [, attributes, inside] of (parts[2] ?? '').matchAll(ROWS)) {
      number = Number(attribute(attributes!, 'r') ?? number + 1);
      let column = 0;
      const cells: Cell[] = [];
      for (const [, own, content = ''] of (inside ?? '').matchAll(CELLS)) {
        const letters = /^[A-Z]+/.exec(attribute(own!, 'r') ?? '')?.[0];
        column = letters === undefined ? column + 1 : columnNumber(letters);
        cells.push(this.cell(name, number, columnName(column), own!, content));
      }
      const row = { number, attributes: without(attributes!, 'r'), cells };
      sheet.rows.push(row);
      this.block(sheet, row);
    }
    this.sheets.push(sheet);
  }

  private cell(
    sheet: string,
    row: number,
    column: string,
    own: string,
    inside: string,
  ): Cell {
    const type = attribute(own, 't');
    const cell: Cell = { column, attributes: without(own, 'r'), inside };
    const formula = FORMULA.exec(inside);
    if (formula !== null) {
      const kind = attribute(formula[1]!, 't') ?? 'normal';
      if (kind !== 'normal') {
        this.problem(
          `a ${kind} formula cannot be moved; write the formula in the cell itself`,
          sheet,
          `${column}${row}`,
        );
      }
      cell.formula = decode(formula[2] ?? '');
      return cell;
    }
    const item =
      type === 's'
        ? this.strings[Number(/<v>\s*(\d+)\s*<\/v>/.exec(inside)?.[1] ?? -1)]
        : type === 'inlineStr'
          ? itemOf(inside)
          : undefined;
    if (item?.text.includes('{{')) {
      cell.template = item.text;
      if (item.runs !== undefined) cell.runs = item.runs;
    }
    return cell;
  }

  /** Makes `row` part of a block when its cells name items of a list. */
  private block(sheet: Sheet, row: SheetRow) {
    const roots = new Set<string>();
    for (const { template, column } of row.cells) {
      if (template === undefined) continue;
      for (const [, field] of template.matchAll(PLACEHOLDER)) {
        this.placeholders += 1;
        const root = field!.split('.')[0]!;
        const known =
          this.data.single.has(field!) ||
          this.data.lists.get(root)?.fields.has(field!) === true;
        if (!known) {
          this.problem(
            `there is no {{${field!.slice(0, 80)}}}`,
            sheet.name,
            `${column}${row.number}`,
          );
        } else if (this.data.lists.has(root)) roots.add(root);
      }
    }
    if (roots.size === 0) return;
    const root = [...roots].find((one) => {
      const { within } = this.data.lists.get(one)!;
      return [...roots].every(
        (other) => other === one || within.includes(other),
      );
    });
    if (root === undefined) {
      this.problem(
        `a row cannot hold both {{${[...roots].join('.…}} and {{')}.…}}`,
        sheet.name,
        `A${row.number}`,
      );
      return;
    }
    const last = sheet.blocks.at(-1);
    if (last?.root === root && last.start + last.height === row.number) {
      last.height += 1;
      return;
    }
    sheet.blocks.push({
      start: row.number,
      height: 1,
      root,
      rows: this.data.lists.get(root)!.rows,
    });
  }

  check() {
    if (this.placeholders === 0 && this.problems.length === 0) {
      this.problems.push({
        message: 'the template has no {{…}} to fill',
      });
    }
    for (const sheet of this.sheets) {
      if (moved(sheet, sheet.rows.at(-1)?.number ?? 0, 'last') > ROW_LIMIT) {
        this.problem(
          'the sheet would have more rows than Excel holds',
          sheet.name,
        );
      }
    }
  }

  write(sheet: Sheet): string {
    const out: string[] = [];
    for (let k = 0; k < sheet.rows.length;) {
      const row = sheet.rows[k]!;
      const block = blockOf(sheet, row.number);
      if (block === undefined) {
        out.push(this.row(sheet, row, moved(sheet, row.number, 'first')));
        k += 1;
        continue;
      }
      const rows = sheet.rows.slice(k, k + block.height);
      for (let instance = 0; instance < times(block); instance += 1) {
        for (const one of rows) {
          out.push(
            this.row(sheet, one, moved(sheet, one.number, instance), {
              block,
              instance,
            }),
          );
        }
      }
      k += block.height;
    }
    const before = sheet.before.replace(
      new RegExp(`<dimension\\b${ATTRIBUTES}/>`),
      '',
    );
    return `${before}<sheetData>${out.join('')}</sheetData>${this.rest(sheet)}`;
  }

  private row(
    sheet: Sheet,
    row: SheetRow,
    number: number,
    at?: { block: Block; instance: number },
  ): string {
    // A height Excel worked out for the template's text is not this text's.
    const fixed = /^(1|true)$/.test(
      attribute(row.attributes, 'customHeight') ?? '',
    );
    const attributes =
      at === undefined || fixed
        ? row.attributes
        : without(row.attributes, 'ht');
    const values = at?.block.rows[at.instance];
    const cells = row.cells.map((cell) => {
      const place = `<c r="${cell.column}${number}"`;
      if (cell.formula !== undefined) {
        const text = movedFormula(this.sheets, sheet, cell.formula, at);
        return `${place}${without(cell.attributes, 't')}><f>${escapeXml(text)}</f></c>`;
      }
      if (cell.template === undefined) {
        return cell.inside === ''
          ? `${place}${cell.attributes}/>`
          : `${place}${cell.attributes}>${cell.inside}</c>`;
      }
      const own = without(cell.attributes, 't');
      const valueOf = (field: string): Value =>
        this.data.single.get(field) ?? values?.get(field) ?? '';
      const alone = /^\{\{\s*([^{}]*?)\s*\}\}$/.exec(cell.template);
      const value =
        alone === null
          ? cell.template.replace(PLACEHOLDER, (_, field: string) =>
              String(valueOf(field)),
            )
          : valueOf(alone[1]!);
      if (typeof value === 'number')
        return `${place}${own}><v>${value}</v></c>`;
      if (value === '') return `${place}${own}/>`;
      if (cell.runs !== undefined) {
        const runs = cutRuns(filledRuns(cell.runs, valueOf))
          .filter(({ text }) => text !== '')
          .map(
            ({ properties, text }) =>
              `<r>${properties}<t xml:space="preserve">${cellText(text)}</t></r>`,
          );
        return `${place}${own} t="inlineStr"><is>${runs.join('')}</is></c>`;
      }
      return `${place}${own} t="inlineStr"><is><t xml:space="preserve">${cellText(value)}</t></is></c>`;
    });
    return `<row r="${number}"${attributes}>${cells.join('')}</row>`;
  }

  /** What follows the rows: merged cells, filters, formats and links, where their cells went. */
  private rest(sheet: Sheet): string {
    return sheet.after
      .replace(
        /<(conditionalFormatting|dataValidation)\b[^>]*>[^]*?<\/\1>/g,
        (rule) => {
          // Written for the first cell it is on, as Excel has it.
          const top = CELL.exec(
            (attribute(rule, 'sqref') ?? '').split(/[ :]/)[0]!,
          );
          const block =
            top === null ? undefined : blockOf(sheet, Number(top[2]));
          return rule.replace(
            /(<formula[12]?(?:\s[^>]*)?>)([^]*?)(<\/formula[12]?>)/g,
            (_, start: string, formula: string, end: string) =>
              `${start}${escapeXml(
                movedFormula(
                  this.sheets,
                  sheet,
                  decode(formula),
                  block && { block, instance: 0 },
                ),
              )}${end}`,
          );
        },
      )
      .replace(
        new RegExp(`<mergeCells\\b${ATTRIBUTES}>([^]*?)</mergeCells>`),
        (_, inside: string) => {
          const merged: string[] = [];
          for (const [tag] of inside.matchAll(
            new RegExp(`<mergeCell\\b${ATTRIBUTES}>`, 'g'),
          )) {
            const ref = attribute(tag, 'ref') ?? '';
            const [from, to = from] = ref
              .split(':')
              .map((one) => CELL.exec(one));
            const block =
              from && to ? blockOf(sheet, Number(from[2])) : undefined;
            if (
              from &&
              to &&
              block &&
              blockOf(sheet, Number(to[2])) === block
            ) {
              for (let k = 0; k < times(block); k += 1) {
                merged.push(
                  `${from[1]}${moved(sheet, Number(from[2]), k)}:${to[1]}${moved(sheet, Number(to[2]), k)}`,
                );
              }
            } else merged.push(movedRange(sheet, ref));
          }
          return `<mergeCells count="${merged.length}">${merged.map((ref) => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`;
        },
      )
      .replace(
        /(<(?!mergeCell\b)[^<>]*?\s(?:ref|sqref)=")([^"]*)(")/g,
        (_, start: string, refs: string, end: string) =>
          `${start}${refs
            .split(' ')
            .map((ref) => movedRange(sheet, ref))
            .join(' ')}${end}`,
      );
  }
}

/** The same bytes for the same content: no time of writing in the file. */
const WRITTEN = new Date(1980, 0, 1);

/** The parts of a workbook as one file. */
export function pack(parts: Readonly<Record<string, Uint8Array>>): Uint8Array {
  return zipSync(parts, { level: 6, mtime: WRITTEN });
}

/** The parts of an `.xlsx` file, and its workbook. */
export function unpack(file: Uint8Array):
  | {
      ok: true;
      parts: Record<string, Uint8Array>;
      read: (path: string) => string | undefined;
      workbookPath: string;
      workbook: string;
      relations: ReturnType<typeof relationsOf>;
    }
  | { ok: false; problem: 'not-xlsx' | 'too-large' } {
  let parts: Record<string, Uint8Array>;
  let unpacked = 0;
  try {
    parts = unzipSync(file, {
      filter: ({ originalSize }) => {
        unpacked += originalSize;
        return unpacked <= UNPACKED_LIMIT;
      },
    });
  } catch {
    return { ok: false, problem: 'not-xlsx' };
  }
  if (unpacked > UNPACKED_LIMIT) return { ok: false, problem: 'too-large' };
  const read = (path: string) => {
    const part = Object.hasOwn(parts, path) ? parts[path] : undefined;
    return part === undefined ? undefined : strFromU8(part);
  };
  const workbookPath =
    relationsOf(read, '').find(({ type }) => type === 'officeDocument')
      ?.target ?? 'xl/workbook.xml';
  const workbook = read(workbookPath);
  if (workbook === undefined || !workbook.includes('<sheets')) {
    return { ok: false, problem: 'not-xlsx' };
  }
  const relations = relationsOf(read, workbookPath);
  return { ok: true, parts, read, workbookPath, workbook, relations };
}

/**
 * The workbook `template` with its `{{…}}` filled (F15). A row naming items
 * of a list stands once for each; neighbouring rows of one list repeat
 * together. Styles, widths and everything else are the template's.
 */
export function fillTemplate(
  template: Uint8Array,
  data: TemplateData,
): { bytes?: Uint8Array; problems: TemplateProblem[] } {
  const refused = (message: string) => ({ problems: [{ message }] });
  const opened = unpack(template);
  if (!opened.ok) {
    return refused(
      opened.problem === 'too-large'
        ? 'the template is too large'
        : 'the template is not an .xlsx file',
    );
  }
  const { parts, read, workbookPath, relations } = opened;
  let { workbook } = opened;
  const strings = relations.find(({ type }) => type === 'sharedStrings');
  const items = strings === undefined ? '' : (read(strings.target) ?? '');
  const filler = new Template(
    data,
    [...items.matchAll(/<si(?:\s[^>]*)?(?:\/>|>([^]*?)<\/si>)/g)].map(
      ([, inside]) => itemOf(inside ?? ''),
    ),
  );
  for (const [tag] of workbook.matchAll(
    new RegExp(`<sheet\\s${ATTRIBUTES}>`, 'g'),
  )) {
    const relation = relations.find(
      ({ id, type }) => type === 'worksheet' && id === attribute(tag, 'r:id'),
    );
    const xml = relation === undefined ? undefined : read(relation.target);
    if (xml === undefined) continue;
    filler.sheet(attribute(tag, 'name') ?? '', relation!.target, xml);
  }
  filler.check();
  if (filler.problems.length > 0) return { problems: filler.problems };

  const out = { ...parts };
  let formulas = false;
  for (const sheet of filler.sheets) {
    out[sheet.path] = strToU8(filler.write(sheet));
    formulas ||= sheet.rows.some(({ cells }) =>
      cells.some(({ formula }) => formula !== undefined),
    );
    for (const { type, target } of relationsOf(read, sheet.path)) {
      const xml = type === 'table' ? read(target) : undefined;
      if (xml === undefined) continue;
      out[target] = strToU8(
        xml.replace(
          /(\sref=")([^"]*)(")/g,
          (_, start: string, ref: string, end: string) =>
            `${start}${movedRange(sheet, ref)}${end}`,
        ),
      );
    }
  }
  workbook = workbook.replace(
    new RegExp(`(<definedName\\b${ATTRIBUTES}>)([^]*?)(</definedName>)`, 'g'),
    (_, start: string, formula: string, end: string) =>
      `${start}${escapeXml(movedFormula(filler.sheets, undefined, decode(formula)))}${end}`,
  );
  if (formulas) {
    // The results kept in the template are of other cells.
    workbook = workbook.replace(
      new RegExp(`<calcPr\\b(${ATTRIBUTES})/>`),
      (_, attributes: string) =>
        `<calcPr${without(attributes, 'fullCalcOnLoad')} fullCalcOnLoad="1"/>`,
    );
    if (!workbook.includes('<calcPr')) {
      workbook = workbook.replace(
        /(?=<(?:oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\b|<\/workbook>)/,
        '<calcPr calcId="0" fullCalcOnLoad="1"/>',
      );
    }
    const chain = relations.find(({ type }) => type === 'calcChain');
    if (chain !== undefined) {
      delete out[chain.target];
      const dir = directory(workbookPath);
      const rels = `${dir}_rels/${workbookPath.slice(dir.length)}.rels`;
      const drop = (path: string, pattern: RegExp) => {
        const xml = read(path);
        if (xml !== undefined) out[path] = strToU8(xml.replace(pattern, ''));
      };
      drop(rels, /<Relationship\b[^>]*calcChain[^>]*>/);
      drop('[Content_Types].xml', /<Override\b[^>]*calcChain[^>]*>/);
    }
  }
  out[workbookPath] = strToU8(workbook);
  return { bytes: pack(out), problems: [] };
}
