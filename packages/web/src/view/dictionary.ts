import type { Command, ReadonlyModel } from '@erdmaker/core';
import { droppedTypes, NAME_EMPTY, type FieldEdit } from './edit-commands';
import { parseTypeText } from './type-text';
import { logicalTypeText } from './types';

type Data = ReadonlyModel['dictionaries'][number]['data'];
export type Word = NonNullable<Data['words']>[number];
export type Term = NonNullable<Data['terms']>[number];
export type Domain = NonNullable<Data['domains']>[number];

export type DictionaryKind = 'word' | 'term' | 'domain';

export const KIND_LABEL: Record<DictionaryKind, string> = {
  word: '단어',
  term: '용어',
  domain: '도메인',
};

export const wordsOf = (model: ReadonlyModel): Word[] =>
  model.dictionaries.flatMap(({ data }) => [...(data.words ?? [])]);
export const termsOf = (model: ReadonlyModel): Term[] =>
  model.dictionaries.flatMap(({ data }) => [...(data.terms ?? [])]);
export const domainsOf = (model: ReadonlyModel): Domain[] =>
  model.dictionaries.flatMap(({ data }) => [...(data.domains ?? [])]);

/** A row of the dictionary's list: the name and what it stands for in the database. */
export interface DictionaryRow {
  id: string;
  name: string;
  other: string;
}

export function dictionaryRows(
  model: ReadonlyModel,
  kind: DictionaryKind,
  query: string,
): DictionaryRow[] {
  const wantedText = query.trim().toLowerCase();
  const has = (...texts: (string | undefined)[]) =>
    wantedText === '' ||
    texts.some((text) => text?.toLowerCase().includes(wantedText));
  switch (kind) {
    case 'word':
      return wordsOf(model)
        .filter((word) =>
          has(
            word.name,
            word.abbreviation,
            word.englishName,
            ...(word.synonyms ?? []),
          ),
        )
        .map(({ id, name, abbreviation }) => ({
          id,
          name,
          other: abbreviation ?? '',
        }));
    case 'term':
      return termsOf(model)
        .filter((term) =>
          has(term.name, term.physicalName, ...(term.synonyms ?? [])),
        )
        .map(({ id, name, physicalName }) => ({
          id,
          name,
          other: physicalName ?? '',
        }));
    case 'domain':
      return domainsOf(model)
        .filter((domain) => has(domain.name, domain.category, domain.id))
        .map(({ id, name, type }) => ({
          id,
          name,
          other: logicalTypeText(type),
        }));
  }
}

/** The text fields the three forms share the making of. */
export type TextField =
  | 'name'
  | 'abbreviation'
  | 'englishName'
  | 'physicalName'
  | 'category'
  | 'definition';
export type ListField = 'synonyms' | 'forbiddenWords';

type Change = { set: Record<string, unknown> } | { unset: string[] };

/** `word.update`, `term.update` or `domain.update` of one item. */
export const updateCommand = (
  kind: DictionaryKind,
  id: string,
  change: Change,
): Command => ({ type: `${kind}.update`, id, ...change }) as Command;

export function textEdit(
  kind: DictionaryKind,
  id: string,
  field: TextField,
  before: string,
  text: string,
): FieldEdit {
  const next = field === 'definition' ? text : text.trim();
  if (next === before) return {};
  if (next === '') {
    return field === 'name'
      ? { error: NAME_EMPTY }
      : { command: updateCommand(kind, id, { unset: [field] }) };
  }
  return { command: updateCommand(kind, id, { set: { [field]: next } }) };
}

export const listText = (list: readonly string[] | undefined) =>
  (list ?? []).join(', ');

/**
 * The items of `text`; one of `before` with a comma in it stays whole. The
 * items of `before` are looked for in their order first: `A, B, A, B` of `A`,
 * `B` and `A, B` is the three.
 */
function itemsOf(text: string, before: readonly string[]): string[] {
  const whole = before
    .filter((item) => item.includes(','))
    .sort((a, b) => b.length - a.length);
  const items: string[] = [];
  let next = 0;
  for (let rest = text.trimStart(); rest !== '';) {
    const here = (item: string) =>
      item !== '' &&
      rest.startsWith(item) &&
      /^\s*(?:,|$)/.test(rest.slice(item.length));
    const at = before.findIndex((item, n) => n >= next && here(item));
    if (at >= 0) next = at + 1;
    const kept = at >= 0 ? before[at] : whole.find(here);
    const end = rest.indexOf(',', kept?.length ?? 0);
    const item = (end < 0 ? rest : rest.slice(0, end)).trim();
    if (item !== '') items.push(item);
    rest = end < 0 ? '' : rest.slice(end + 1).trimStart();
  }
  return items;
}

/** A list written with commas; blank unsets it. */
export function listEdit(
  kind: DictionaryKind,
  id: string,
  field: ListField,
  before: readonly string[] | undefined,
  text: string,
): FieldEdit {
  if (text === listText(before)) return {};
  const list = [...new Set(itemsOf(text, before ?? []))];
  return {
    command: updateCommand(
      kind,
      id,
      list.length === 0 ? { unset: [field] } : { set: { [field]: list } },
    ),
  };
}

export const DOMAIN_TYPE_ERROR =
  '타입을 읽지 못했습니다. 예: varchar(100), bigint, decimal(12,2)';

/** A domain's logical type off its text, and the DBMS types an SQL type needs; a domain has no domain. */
export function domainType(
  model: ReadonlyModel,
  text: string,
):
  { type: Domain['type']; physicalTypes?: Record<string, string> } | undefined {
  const edit = parseTypeText({ ...model, dictionaries: [] }, text);
  if (edit.kind !== 'type') return undefined;
  return edit.types === undefined
    ? { type: edit.type }
    : { type: edit.type, physicalTypes: edit.types };
}

/** A new type takes the DBMS types written for the old one with it: they win over it in the DDL. */
export function domainTypeEdit(
  model: ReadonlyModel,
  domain: Domain,
  text: string,
): FieldEdit {
  if (text.trim() === logicalTypeText(domain.type)) return {};
  const read = domainType(model, text);
  if (read === undefined) return { error: DOMAIN_TYPE_ERROR };
  const old = domain.physicalTypes;
  return {
    command: updateCommand('domain', domain.id, {
      set: read,
      ...(old === undefined || read.physicalTypes !== undefined
        ? {}
        : { unset: ['physicalTypes'] }),
    }),
    ...droppedTypes(old, read.physicalTypes),
  };
}

/** The DBMSs a domain may have a type of its own for: the model's, and those it has. */
export function dbmsNames(model: ReadonlyModel, domain: Domain): string[] {
  const targets = (model.manifest?.data.targets ?? []).map(({ dbms }) => dbms);
  return [...new Set([...targets, ...Object.keys(domain.physicalTypes ?? {})])];
}

export function physicalTypeEdit(
  domain: Domain,
  dbms: string,
  text: string,
): FieldEdit {
  const now: Record<string, string> = { ...domain.physicalTypes };
  const next = text.trim();
  if (next === (now[dbms] ?? '')) return {};
  // `Object.entries` keeps the others' order; the value goes whole (F05).
  const rest = Object.entries(now).filter(([name]) => name !== dbms);
  const types =
    next === ''
      ? rest
      : dbms in now
        ? Object.entries({ ...now, [dbms]: next })
        : [...rest, [dbms, next]];
  return {
    command: updateCommand(
      'domain',
      domain.id,
      types.length === 0
        ? { unset: ['physicalTypes'] }
        : { set: { physicalTypes: Object.fromEntries(types) } },
    ),
  };
}

/** Whether the item is of a dictionary outside the model's folder: other models may use it. */
export function isShared(
  model: ReadonlyModel,
  kind: DictionaryKind,
  id: string,
): boolean {
  const list = `${kind}s` as const;
  const found = model.dictionaries.find(({ data }) =>
    data[list]?.some((item: { readonly id: string }) => item.id === id),
  );
  return (
    found !== undefined &&
    model.dir !== '' &&
    !found.file.startsWith(`${model.dir}/`)
  );
}

/** Where an item is used: what deleting it would break. */
export interface Uses {
  terms: Term[];
  attributes: { entity: string; attribute: string; text: string }[];
}

export function usesOf(
  model: ReadonlyModel,
  kind: DictionaryKind,
  id: string,
): Uses {
  const terms =
    kind === 'word'
      ? termsOf(model).filter((term) => term.words?.includes(id) === true)
      : kind === 'domain'
        ? termsOf(model).filter((term) => term.domain === id)
        : [];
  const attributes =
    kind === 'word'
      ? []
      : model.entities.flatMap(({ data }) =>
          data.attributes
            .filter((attribute) => attribute[kind] === id)
            .map((attribute) => ({
              entity: data.id,
              attribute: attribute.id,
              text: `${data.name}.${attribute.name}`,
            })),
        );
  return { terms, attributes };
}
