import type { ReadonlyModel } from '@erdmaker/core';
import type { Attribute } from './names';
import { typeText } from './types';

type DataType = NonNullable<Attribute['type']>;
type Base = DataType['base'];

/** What a type cell's text means (appendix C.3). */
export type TypeEdit =
  | { kind: 'clear' }
  | { kind: 'domain'; domain: string }
  | { kind: 'type'; type: DataType }
  | { kind: 'invalid' };

/** The text under a type cell the parser could not read (appendix C.3, E.4). */
export const TYPE_TEXT_ERROR =
  '타입을 읽지 못했습니다. 예: string(100), decimal(12,2), 또는 도메인 이름';

/** The arguments each base takes: a length, a precision, or a precision and a scale. */
const ARGUMENTS: Record<Base, 'none' | 'length' | 'precision' | 'scale'> = {
  string: 'length',
  binary: 'length',
  decimal: 'scale',
  float: 'precision',
  time: 'precision',
  datetime: 'precision',
  integer: 'none',
  boolean: 'none',
  date: 'none',
  json: 'none',
  uuid: 'none',
};

const isBase = (text: string): text is Base => Object.hasOwn(ARGUMENTS, text);

const TYPE_PATTERN = /^([a-z]+)(?:\((\d+)(?:,\s*(\d+))?\))?$/;

/** A digit run as a safe integer of at least `least`, else `undefined`. */
function count(digits: string, least: number): number | undefined {
  const value = Number(digits);
  return Number.isSafeInteger(value) && value >= least ? value : undefined;
}

function domains(model: ReadonlyModel) {
  return model.dictionaries.flatMap(({ data }) => data.domains ?? []);
}

/** The domain whose name is `text` (the first), else the one whose ID is. */
function domainFor(model: ReadonlyModel, text: string): string | undefined {
  const all = domains(model);
  return (
    all.find((domain) => domain.name === text)?.id ??
    all.find((domain) => domain.id === text)?.id
  );
}

function logicalType(text: string): DataType | undefined {
  const match = TYPE_PATTERN.exec(text);
  if (match === null) return undefined;
  const [, base = '', first, second] = match;
  if (!isBase(base)) return undefined;
  const takes = ARGUMENTS[base];
  if (first === undefined) return { base };
  if (takes === 'none') return undefined;
  const leading = count(first, 1);
  if (leading === undefined) return undefined;
  if (second === undefined) {
    return takes === 'length'
      ? { base, length: leading }
      : { base, precision: leading };
  }
  if (takes !== 'scale') return undefined;
  const scale = count(second, 0);
  return scale === undefined ? undefined : { base, precision: leading, scale };
}

/**
 * Reads a type cell's text (appendix C.3): blank clears, a domain's name or
 * ID names the domain, a logical type is a base with its arguments, and
 * anything else is invalid.
 */
export function parseTypeText(model: ReadonlyModel, text: string): TypeEdit {
  const trimmed = text.trim();
  if (trimmed === '') return { kind: 'clear' };
  const domain = domainFor(model, trimmed);
  if (domain !== undefined) return { kind: 'domain', domain };
  const type = logicalType(trimmed);
  return type === undefined ? { kind: 'invalid' } : { kind: 'type', type };
}

/**
 * The text a type cell opens with: the logical notation (F09 appendix E.1),
 * so that committing it unchanged gives no command.
 */
export const typeEditText = (model: ReadonlyModel, attribute: Attribute) =>
  typeText(model, attribute, 'logical');

/** The domain names for the type cell's `datalist`, in dictionary order, once each. */
export function domainChoices(model: ReadonlyModel): string[] {
  return [...new Set(domains(model).map((domain) => domain.name))];
}
