import {
  diffModels,
  type DiffChange,
  type DiffCount,
  type DiffField,
  type DiffKind,
  type ModelDiff,
  type ReadonlyModel,
} from '@erdmaker/core';
import {
  parseChangeset,
  replayChangeset,
  type Changeset,
} from '@erdmaker/mcp/changeset';
import type { AppState } from '../state/store';

/** What the canvas marks of an entity. */
export interface EntityMark {
  change: DiffChange;
  /** The attributes that differ; none of an added or a removed entity. */
  attributes: ReadonlyMap<string, DiffChange>;
}

export interface Comparison {
  diff: ModelDiff;
  /** The later model with what was removed still in it, to draw. */
  model: ReadonlyModel;
  entities: ReadonlyMap<string, EntityMark>;
  relationships: ReadonlyMap<string, DiffChange>;
}

export const CHANGE_MARK: Record<DiffChange, string> = {
  added: '+',
  modified: '~',
  removed: '−',
};
export const CHANGE_TEXT: Record<DiffChange, string> = {
  added: '추가',
  modified: '변경',
  removed: '삭제',
};
export const DIFF_KIND_LABEL: Record<DiffKind, string> = {
  model: '모델',
  entity: '엔터티',
  relationship: '관계',
  subtype: '서브타입',
  'subject-area': '주제영역',
  word: '단어',
  term: '용어',
  domain: '도메인',
};

type EntityItem = ReadonlyModel['entities'][number];

/** `after` with the attributes only `before` has, each after the one it followed. */
function withRemovedAttributes(
  after: EntityItem,
  before: EntityItem,
): EntityItem {
  const attributes = [...after.data.attributes];
  const there = new Set(attributes.map(({ id }) => id));
  before.data.attributes.forEach((attribute, at) => {
    if (there.has(attribute.id)) return;
    const previous = before.data.attributes[at - 1]?.id;
    const place = attributes.findIndex(({ id }) => id === previous);
    attributes.splice(place + 1, 0, attribute);
  });
  return attributes.length === after.data.attributes.length
    ? after
    : { ...after, data: { ...after.data, attributes } };
}

/** The items of `before` whose ids `after` does not have. */
function gone<T extends { readonly data: { readonly id: string } }>(
  before: readonly T[],
  after: readonly T[],
): T[] {
  const there = new Set(after.map(({ data }) => data.id));
  return before.filter(({ data }) => !there.has(data.id));
}

/** The model to draw: `after`, and what only `before` has. `open` is the model the tabs are of. */
function union(
  before: ReadonlyModel,
  after: ReadonlyModel,
  open: ReadonlyModel,
): ReadonlyModel {
  const was = new Map(before.entities.map((item) => [item.data.id, item]));
  const removed = gone(before.entities, after.entities);
  const removedIds = new Set(removed.map(({ data }) => data.id));
  const areaOf = (model: ReadonlyModel, id: string) =>
    model.subjectAreas.find(({ data }) => data.id === id);
  return {
    ...after,
    entities: [
      ...after.entities.map((item) => {
        const old = was.get(item.data.id);
        return old === undefined ? item : withRemovedAttributes(item, old);
      }),
      ...removed,
    ],
    relationships: [
      ...after.relationships,
      ...gone(before.relationships, after.relationships),
    ],
    subtypes: [...after.subtypes, ...gone(before.subtypes, after.subtypes)],
    subjectAreas: open.subjectAreas.map((item) => {
      const area = areaOf(after, item.data.id) ?? item;
      const lost = (areaOf(before, item.data.id)?.data.entities ?? []).filter(
        (id) => removedIds.has(id) && !area.data.entities.includes(id),
      );
      return lost.length === 0
        ? area
        : {
            ...area,
            data: { ...area.data, entities: [...area.data.entities, ...lost] },
          };
    }),
    layouts: [
      ...after.layouts.map((item) => {
        const old = before.layouts.find(
          ({ data }) => data.subjectArea === item.data.subjectArea,
        );
        const lost = Object.entries(old?.data.nodes ?? {}).filter(([id]) =>
          removedIds.has(id),
        );
        return lost.length === 0
          ? item
          : {
              ...item,
              data: {
                ...item.data,
                nodes: { ...item.data.nodes, ...Object.fromEntries(lost) },
              },
            };
      }),
      // A layout that went too still says where the removed boxes stood.
      ...before.layouts.flatMap((item) => {
        const { subjectArea } = item.data;
        if (
          after.layouts.some(({ data }) => data.subjectArea === subjectArea)
        ) {
          return [];
        }
        const lost = Object.entries(item.data.nodes ?? {}).filter(([id]) =>
          removedIds.has(id),
        );
        return lost.length === 0
          ? []
          : [
              {
                ...item,
                data: { ...item.data, nodes: Object.fromEntries(lost) },
              },
            ];
      }),
    ],
  };
}

/** What differs from `before` to `after`, and the model that shows both. */
export function compareModels(
  before: ReadonlyModel,
  after: ReadonlyModel,
  open: ReadonlyModel = after,
): Comparison {
  const diff = diffModels(before, after);
  const entities = new Map<string, EntityMark>();
  const relationships = new Map<string, DiffChange>();
  for (const { kind, id, change, attributes } of diff.items) {
    if (kind === 'relationship') relationships.set(id, change);
    if (kind !== 'entity') continue;
    entities.set(id, {
      change,
      attributes: new Map(
        change === 'modified'
          ? attributes.map((part) => [part.id, part.change])
          : [],
      ),
    });
  }
  return { diff, model: union(before, after, open), entities, relationships };
}

/** A changeset run on a model: what the model would be, or why it does not fit. */
export type Evaluated =
  | { ok: true; changeset: Changeset; after: ReadonlyModel }
  | { ok: false; changeset?: Changeset; message: string };

function evaluate(
  model: ReadonlyModel,
  id: string,
  text: string,
  takenFiles: readonly string[],
): Evaluated {
  const parsed = parseChangeset(text, id, model.manifest?.data.id ?? '');
  if (!parsed.ok) return parsed;
  const { changeset } = parsed;
  const run = replayChangeset(model, id, changeset, takenFiles);
  if (run.ok) return { ok: true, changeset, after: run.model };
  return {
    ok: false,
    changeset,
    message: 'rejected' in run ? run.rejected.message : run.stale.message,
  };
}

const evaluations = new WeakMap<
  ReadonlyModel,
  Map<
    string,
    { text: string; takenFiles: readonly string[]; result: Evaluated }
  >
>();

/**
 * `text`, the changeset file `id`, on `model`; worked out once for each model
 * and text. `takenFiles` are paths of the folder that are no file of the model.
 */
export function evaluateChangeset(
  model: ReadonlyModel,
  id: string,
  text: string,
  takenFiles: readonly string[],
): Evaluated {
  let known = evaluations.get(model);
  if (known === undefined) evaluations.set(model, (known = new Map()));
  const found = known.get(id);
  if (found?.text === text && found.takenFiles === takenFiles) {
    return found.result;
  }
  const result = evaluate(model, id, text, takenFiles);
  known.set(id, { text, takenFiles, result });
  return result;
}

const comparisons = new WeakMap<
  ReadonlyModel,
  WeakMap<ReadonlyModel, Comparison>
>();

/** `before` to `after` for the open model's tabs; worked out once for each pair. */
export function comparisonFor(
  before: ReadonlyModel,
  after: ReadonlyModel,
  open: ReadonlyModel,
): Comparison {
  let known = comparisons.get(before);
  if (known === undefined) comparisons.set(before, (known = new WeakMap()));
  let found = known.get(after);
  if (found === undefined) {
    known.set(after, (found = compareModels(before, after, open)));
  }
  return found;
}

type Shown = Pick<AppState, 'compare' | 'loaded' | 'changesets' | 'takenFiles'>;

/** Whether a file of the folder could not be read: what it holds would look removed. */
const hasUnread = ({ issues }: NonNullable<AppState['loaded']>): boolean =>
  issues.some(
    ({ severity, rule }) => severity === 'error' && !/^[RP]\d+$/.test(rule),
  );

/** The comparison on screen, or `null` with none (or a changeset that does not fit, or a file that cannot be read). */
export function comparisonOf(state: Shown): Comparison | null {
  const { compare, loaded, changesets, takenFiles } = state;
  if (compare === null || loaded === null) return null;
  const { model } = loaded;
  if (compare.kind === 'version') {
    return hasUnread(loaded)
      ? null
      : comparisonFor(compare.before, model, model);
  }
  const file = changesets.find(({ id }) => id === compare.id);
  if (file === undefined) return null;
  const result = evaluateChangeset(model, file.id, file.text, takenFiles);
  return result.ok ? comparisonFor(model, result.after, model) : null;
}

/** The two models the comparison on screen is of, or `null` with none. */
export function comparedModels(
  state: Shown,
): { before: ReadonlyModel; after: ReadonlyModel } | null {
  const { compare, loaded, changesets, takenFiles } = state;
  if (compare === null || loaded === null || comparisonOf(state) === null) {
    return null;
  }
  const { model } = loaded;
  if (compare.kind === 'version') {
    return { before: compare.before, after: model };
  }
  const file = changesets.find(({ id }) => id === compare.id)!;
  const result = evaluateChangeset(model, file.id, file.text, takenFiles);
  return result.ok ? { before: model, after: result.after } : null;
}

/** The model the canvas draws: the comparison's while there is one. */
export const shownModel = (state: Shown): ReadonlyModel | undefined =>
  comparisonOf(state)?.model ?? state.loaded?.model;

/** `엔터티 1개 추가, 속성 2개 변경(타입 1건)`. */
export function summaryText({ items, counts }: ModelDiff): string {
  if (items.length === 0) return '다른 것이 없습니다';
  const parts: string[] = [];
  const add = (label: string, count: DiffCount, note = '') => {
    for (const change of ['added', 'modified', 'removed'] as const) {
      if (count[change] === 0) continue;
      parts.push(
        `${label} ${count[change]}개 ${CHANGE_TEXT[change]}${change === 'modified' ? note : ''}`,
      );
    }
  };
  for (const kind of Object.keys(DIFF_KIND_LABEL) as DiffKind[]) {
    add(DIFF_KIND_LABEL[kind], counts[kind]);
    if (kind !== 'entity') continue;
    add(
      '속성',
      counts.attribute,
      counts.attributeType > 0 ? `(타입 ${counts.attributeType}건)` : '',
    );
    add('키', counts.key);
  }
  return parts.join(', ');
}

export const FIELD_LABEL: Readonly<Record<string, string>> = {
  name: '논리명',
  'physical.name': '물리명',
  'physical.schema': '스키마',
  type: '타입',
  domain: '도메인',
  term: '용어',
  nullable: 'NULL 허용',
  definition: '정의',
  note: '메모',
  scope: '범위',
  kind: '종류',
  attributes: '속성',
  keys: '키',
  entities: '엔터티 목록',
  members: '서브타입 목록',
  abbreviation: '약어',
  physicalName: '물리명',
  words: '단어 조합',
};

/** The most characters of a value shown. */
const VALUE_LIMIT = 80;

export function valueText(
  value: DiffField['before'],
  field: string,
  limit = VALUE_LIMIT,
): string {
  if (value === undefined) return '없음';
  let text: string;
  if (
    field === 'type' &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    const { base, length, precision, scale } = value;
    const sizes = [length ?? precision, scale].filter((x) => x !== undefined);
    text = `${String(base)}${sizes.length > 0 ? `(${sizes.join(',')})` : ''}`;
  } else {
    text = typeof value === 'string' ? value : JSON.stringify(value);
  }
  const chars = [...text];
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : text;
}

const isNames = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/** `타입: string(320) → string(100)`. */
export function fieldText({ field, before, after }: DiffField): string {
  if (isNames(before ?? []) && isNames(after ?? [])) {
    const was = (before ?? []) as string[];
    const is = (after ?? []) as string[];
    const parts = [
      ...is.filter((id) => !was.includes(id)).map((id) => `+ ${id}`),
      ...was.filter((id) => !is.includes(id)).map((id) => `− ${id}`),
    ];
    const label = FIELD_LABEL[field] ?? field;
    return parts.length === 0
      ? `${label}의 순서가 바뀜`
      : `${label}: ${parts.join(', ')}`;
  }
  return `${FIELD_LABEL[field] ?? field}: ${valueText(before, field)} → ${valueText(after, field)}`;
}
