import type { DictionaryIndex } from '../command/dictionary/dictionary-index.js';
import { readDefaultValue, readText } from '../command/dictionary/read.js';
import type { DataType, DefaultValue } from '../model/types.js';
import { field } from '../validate/plain.js';
import { type AttributePlace, columnType } from './column-type.js';
import type { CheckedDialect } from './dialect-check.js';
import { checkIdentifier } from './names.js';
import { physicalNameOf } from './read.js';
import {
  attributeObject,
  cite,
  codePoints,
  domainObject,
  unencodable,
} from './text.js';
import type { DdlColumn, DdlIssue } from './types.js';

/** `unencodable-text` for `text` at `path` when it holds what DDL cannot (FR-05). */
export function checkText(
  text: string,
  at: { file: string; path: string; object: string; field: string },
  issues: DdlIssue[],
): void {
  if (!unencodable(text)) return;
  issues.push({
    code: 'unencodable-text',
    severity: 'error',
    file: at.file,
    path: at.path,
    message: `${at.object}: ${at.field} holds a character that cannot be written to DDL`,
  });
}

/** `comment-too-long` when `name` has more code points than `max` (FR-05). */
export function checkComment(
  dialect: CheckedDialect,
  name: string,
  max: number | undefined,
  at: { file: string; path: string; object: string },
  issues: DdlIssue[],
): void {
  if (max === undefined) return;
  const length = codePoints(name);
  if (length <= max) return;
  issues.push({
    code: 'comment-too-long',
    severity: 'error',
    file: at.file,
    path: at.path,
    message: `${at.object}: the name is ${length} characters long; ${dialect.id} allows a comment of ${max}`,
  });
}

/**
 * Why a literal default does not fit a known type of `base` (FR-05, the
 * table of decision 42), as the end of the `default-type` message;
 * `undefined` when it fits. An expression is never looked at.
 */
function misfit(
  base: DataType['base'],
  value: DefaultValue,
): string | undefined {
  if (typeof value === 'object') return undefined;
  const kind = typeof value as 'boolean' | 'number' | 'string';
  const fits =
    base === 'boolean'
      ? kind === 'boolean'
      : base === 'integer' || base === 'decimal' || base === 'float'
        ? kind === 'number'
        : kind === 'string';
  if (!fits) return `a ${kind} default does not fit the type ${base}`;
  if (base === 'integer' && !Number.isInteger(value)) {
    return `the default ${String(value)} is not an integer, but the type is integer`;
  }
  return undefined;
}

/** The default of FR-05 as the dialect gets it. */
export function ddlDefault(
  value: DefaultValue,
): NonNullable<DdlColumn['default']> {
  switch (typeof value) {
    case 'string':
      return { kind: 'string', value };
    case 'number':
      // `String(-0)` is already '0'.
      return { kind: 'number', text: String(value) };
    case 'boolean':
      return { kind: 'boolean', value };
    default:
      return { kind: 'expression', text: value.expression };
  }
}

/** The field of a default for `unencodable-text`, when it can hold text. */
function defaultField(
  value: DefaultValue,
): { field: string; text: string } | undefined {
  if (typeof value === 'string') return { field: 'default', text: value };
  if (typeof value === 'object') {
    return { field: 'default/expression', text: value.expression };
  }
  return undefined;
}

/** How the exported columns use one domain (FR-05 "물려받은 것"). */
interface DomainUse {
  /** A column takes the domain's `default`. */
  default: boolean;
  /** One of those columns has a known type. */
  known: boolean;
  /** A column takes the domain's raw type `physicalTypes[<d>]`: its text. */
  raw?: string;
}

/**
 * The domains the exported columns use, so that what a domain hands down
 * is checked once at the domain (decision 43) and only when a column uses
 * it.
 */
export class DomainUses {
  private readonly uses = new Map<string, DomainUse>();

  private of(domain: string): DomainUse {
    let use = this.uses.get(domain);
    if (use === undefined) {
      use = { default: false, known: false };
      this.uses.set(domain, use);
    }
    return use;
  }

  /** A column takes the default of `domain`; `known` when its type is known. */
  takesDefault(domain: string, known: boolean): void {
    const use = this.of(domain);
    use.default = true;
    if (known) use.known = true;
  }

  /** A column takes the raw type `text` of `domain`. */
  takesRaw(domain: string, text: string): void {
    this.of(domain).raw = text;
  }

  /** The issues of the domains used, at the domain in its dictionary file. */
  check(
    dialect: CheckedDialect,
    index: DictionaryIndex,
    issues: DdlIssue[],
  ): void {
    for (const [id, use] of this.uses) {
      const source = index.domainSources.get(id);
      if (source === undefined) continue;
      const at = `/domains/${source.index}`;
      const object = domainObject(id);
      const value = source.default;
      if (use.default && value !== undefined) {
        const text = defaultField(value);
        if (text !== undefined) {
          checkText(
            text.text,
            {
              file: source.file,
              path: `${at}/${text.field}`,
              object,
              field: text.field,
            },
            issues,
          );
        }
        const base = index.domains.get(id)?.type?.base;
        const reason =
          use.known && base !== undefined ? misfit(base, value) : undefined;
        if (reason !== undefined) {
          issues.push({
            code: 'default-type',
            severity: 'error',
            file: source.file,
            path: `${at}/default`,
            message: `${object}: ${reason}`,
          });
        }
      }
      if (use.raw !== undefined) {
        const name = `physicalTypes/${dialect.id}`;
        checkText(
          use.raw,
          { file: source.file, path: `${at}/${name}`, object, field: name },
          issues,
        );
      }
    }
  }
}

/**
 * A column's type as a foreign key compares it (FR-07): a raw type as
 * resolved (before `foreignKeyType`), or the text of a known type.
 */
export type ComparedType = { raw: string } | { known: string };

/** The logical name as a comment; none when it says no more than the name itself. */
export const commentOf = (logical: string | undefined, name: string): string =>
  logical === undefined || logical === name ? '' : logical;

/** A column and what its keys and foreign keys need to know of it. */
export interface BuiltColumn {
  column: DdlColumn;
  /** `false` when the known type may not be in a key (FR-04). */
  keyable: boolean;
  /** Absent when the column has no type or an unsupported one. */
  compared?: ComparedType;
}

/**
 * The column of the exported attribute at `place` (FR-03 to FR-05): its
 * name, type, NOT NULL from `nullable`, default and comment, with the
 * issues of each pushed on `issues`. What a domain hands down is noted on
 * `uses` and checked there.
 */
export function buildColumn(
  dialect: CheckedDialect,
  index: DictionaryIndex,
  attribute: unknown,
  place: AttributePlace,
  issues: DdlIssue[],
  uses: DomainUses,
): BuiltColumn {
  const at = `/attributes/${place.index}`;
  const object = attributeObject(place.attribute, place.entity);
  const where = (name: string) => ({
    file: place.file,
    path: `${at}/${name}`,
    object,
    field: name,
  });
  let name = physicalNameOf(attribute);
  if (name === undefined) {
    name = place.attribute;
    issues.push({
      code: 'physical-name-missing',
      severity: 'warning',
      file: place.file,
      path: at,
      message: `${object}: no physical name; exported as "${cite(place.attribute)}"`,
    });
  } else {
    checkText(name, where('physical/name'), issues);
  }
  checkIdentifier(
    dialect,
    name,
    'column',
    { file: place.file, path: at, object },
    issues,
  );

  const type = columnType(dialect, index, attribute, place, issues);
  if (type?.raw !== undefined) {
    if (type.raw.domain === undefined) {
      checkText(type.raw.text, where(`physical/types/${dialect.id}`), issues);
    } else {
      uses.takesRaw(type.raw.domain, type.raw.text);
    }
  }

  const comment = commentOf(readText(attribute, 'name'), name);
  checkText(comment, where('name'), issues);
  checkComment(
    dialect,
    comment,
    dialect.commentLimit?.column,
    { file: place.file, path: `${at}/name`, object },
    issues,
  );

  const column: DdlColumn = {
    name,
    type: type?.text ?? '',
    notNull: field(attribute, 'nullable') === false,
    comment,
  };
  if (type?.mapped !== undefined) column.mapped = type.mapped;

  const own = field(attribute, 'default');
  const domain = readText(attribute, 'domain');
  let value: DefaultValue | undefined;
  if (own !== undefined) {
    value = readDefaultValue(own);
    if (value !== undefined) {
      const text = defaultField(value);
      if (text !== undefined) checkText(text.text, where(text.field), issues);
      const reason =
        type?.mapped === undefined
          ? undefined
          : misfit(type.mapped.base, value);
      if (reason !== undefined) {
        issues.push({
          code: 'default-type',
          severity: 'error',
          file: place.file,
          path: `${at}/default`,
          message: `${object}: ${reason}`,
        });
      }
    }
  } else if (domain !== undefined) {
    value = index.domainSources.get(domain)?.default;
    if (value !== undefined) {
      uses.takesDefault(domain, type?.mapped !== undefined);
    }
  }
  if (value !== undefined) column.default = ddlDefault(value);
  const built: BuiltColumn = { column, keyable: type?.keyable ?? true };
  if (type !== undefined) {
    built.compared =
      type.raw === undefined ? { known: type.text } : { raw: type.raw.text };
  }
  return built;
}
