import type { Issue, ReadonlyModel } from '@erdmaker/core';
import { ALL_TAB } from '../state/tabs';

/** What an issue is about, for the screen to go to (F11). */
export type IssueTarget =
  | { kind: 'entity'; id: string; attribute?: string }
  | { kind: 'relationship'; id: string }
  | { kind: 'tab'; id: string }
  | { kind: 'domain'; id: string };

/** Where a problem is, of the validation or an export. */
type Place = Pick<Issue, 'file' | 'path'>;

/** `/attributes/3/domain` → 3. */
const ATTRIBUTE_PATH = /^\/attributes\/([0-9]+)(?:\/|$)/;

/** `/keys/0/attributes/1` → 0, 1. */
const KEY_PATH = /^\/keys\/([0-9]+)\/attributes\/([0-9]+)(?:\/|$)/;
const DOMAIN_PATH = /^\/domains\/([0-9]+)(?:\/|$)/;

type Targets = ReadonlyMap<string, (issue: Place) => IssueTarget | null>;

/** Each file's target, so a long list of issues reads the model once. */
function targetsOf(model: ReadonlyModel): Targets {
  const targets = new Map<string, (issue: Place) => IssueTarget | null>();
  const areas = new Set(model.subjectAreas.map((item) => item.data.id));
  for (const { file, data } of model.layouts) {
    const tab = data.subjectArea ?? ALL_TAB;
    if (tab === ALL_TAB || areas.has(tab)) {
      targets.set(file, () => ({ kind: 'tab', id: tab }));
    }
  }
  for (const { file, data } of model.subjectAreas) {
    targets.set(file, () => ({ kind: 'tab', id: data.id }));
  }
  const entities = new Set(model.entities.map((item) => item.data.id));
  for (const { file, data } of model.subtypes) {
    // A subtype has no form: its supertype, which its symbol hangs from.
    if (entities.has(data.supertype)) {
      targets.set(file, () => ({ kind: 'entity', id: data.supertype }));
    }
  }
  for (const { file, data } of model.relationships) {
    targets.set(file, () => ({ kind: 'relationship', id: data.id }));
  }
  for (const { file, data } of model.dictionaries) {
    targets.set(file, (issue) => {
      const at = DOMAIN_PATH.exec(issue.path)?.[1];
      const id = at === undefined ? undefined : data.domains?.[Number(at)]?.id;
      if (id === undefined) return null;
      // Two of one id (R01): the screen would open the first for either.
      const twice =
        model.dictionaries
          .flatMap(({ data: one }) => one.domains ?? [])
          .filter((one) => one.id === id).length > 1;
      return twice ? null : { kind: 'domain', id };
    });
  }
  for (const { file, data } of model.entities) {
    targets.set(file, (issue) => {
      const key = KEY_PATH.exec(issue.path);
      const inKey =
        key && data.keys?.[Number(key[1])]?.attributes[Number(key[2])];
      if (inKey && data.attributes.some(({ id }) => id === inKey)) {
        return { kind: 'entity', id: data.id, attribute: inKey };
      }
      const at = ATTRIBUTE_PATH.exec(issue.path)?.[1];
      const attribute =
        at === undefined ? undefined : data.attributes[Number(at)]?.id;
      return attribute === undefined
        ? { kind: 'entity', id: data.id }
        : { kind: 'entity', id: data.id, attribute };
    });
  }
  return targets;
}

const targetsByModel = new WeakMap<ReadonlyModel, Targets>();

/** The issue's target, or `null` (the manifest, a word or a term, a file not read into the model). */
export function issueTarget(
  model: ReadonlyModel,
  issue: Place,
): IssueTarget | null {
  let targets = targetsByModel.get(model);
  if (targets === undefined) {
    targets = targetsOf(model);
    targetsByModel.set(model, targets);
  }
  return targets.get(issue.file)?.(issue) ?? null;
}

/** The target in logical names: `주문.주문번호`, `고객 → 주문`. */
export function targetName(model: ReadonlyModel, target: IssueTarget): string {
  const entity = (id: string) =>
    model.entities.find(({ data }) => data.id === id)?.data;
  if (target.kind === 'relationship') {
    const link = model.relationships.find(({ data }) => data.id === target.id);
    return link === undefined
      ? target.id
      : `${entity(link.data.parent)?.name ?? link.data.parent} → ${entity(link.data.child)?.name ?? link.data.child}`;
  }
  if (target.kind === 'domain') {
    const domain = model.dictionaries
      .flatMap(({ data }) => data.domains ?? [])
      .find(({ id }) => id === target.id);
    return `도메인 ${domain?.name ?? target.id}`;
  }
  if (target.kind === 'tab') {
    return (
      model.subjectAreas.find(({ data }) => data.id === target.id)?.data.name ??
      '전체'
    );
  }
  const data = entity(target.id);
  const attribute = data?.attributes.find(({ id }) => id === target.attribute);
  return `${data?.name ?? target.id}${attribute === undefined ? '' : `.${attribute.name}`}`;
}

/** An object's issues in words, and the worse kind of them. */
export interface IssueMark {
  severity: 'error' | 'warning';
  text: string;
}

export interface IssueMarks {
  entities: ReadonlyMap<string, IssueMark>;
  relationships: ReadonlyMap<string, IssueMark>;
}

const marksByLoaded = new WeakMap<object, IssueMarks>();

/** The marks of the canvas's boxes and lines, made once for each loaded model. */
export function issueMarks(loaded: {
  model: ReadonlyModel;
  issues: readonly Issue[];
}): IssueMarks {
  const known = marksByLoaded.get(loaded);
  if (known !== undefined) return known;
  const counts = {
    entity: new Map<string, [number, number]>(),
    relationship: new Map<string, [number, number]>(),
  };
  for (const issue of loaded.issues) {
    const target = issueTarget(loaded.model, issue);
    if (target === null) continue;
    if (target.kind === 'tab' || target.kind === 'domain') continue;
    const count = counts[target.kind].get(target.id) ?? [0, 0];
    count[issue.severity === 'error' ? 0 : 1] += 1;
    counts[target.kind].set(target.id, count);
  }
  const marks = (from: Map<string, [number, number]>) =>
    new Map(
      [...from].map(([id, [errors, warnings]]): [string, IssueMark] => [
        id,
        {
          severity: errors > 0 ? 'error' : 'warning',
          text: [
            ...(errors > 0 ? [`오류 ${errors}`] : []),
            ...(warnings > 0 ? [`경고 ${warnings}`] : []),
          ].join(' · '),
        },
      ]),
    );
  const made = {
    entities: marks(counts.entity),
    relationships: marks(counts.relationship),
  };
  marksByLoaded.set(loaded, made);
  return made;
}
