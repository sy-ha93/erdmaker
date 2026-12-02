import type { Issue, ReadonlyModel } from '@erdmaker/core';
import type { Names } from '../state/memory';
import { entityName, type Attribute, type Entity } from './names';
import { areasInTreeOrder } from './tree';

/** The issues tab shows this many issues at most (FR-15). */
export const ISSUE_LIMIT = 200;

/**
 * An attribute's marks in the attribute table's key column (FR-15, P-36):
 * `PK` (the first primary key, P-32), `FK` (migrated) and `AK` (in an
 * alternate key), in that order and joined by a space.
 */
export function keyMarks(entity: Entity, attribute: Attribute): string {
  const keys = entity.keys ?? [];
  const primary = keys.find((key) => key.kind === 'primary');
  const marks: string[] = [];
  if (primary?.attributes.includes(attribute.id) === true) marks.push('PK');
  if ((attribute.migratedFrom?.length ?? 0) > 0) marks.push('FK');
  if (
    keys.some(
      (key) =>
        key.kind === 'alternate' && key.attributes.includes(attribute.id),
    )
  ) {
    marks.push('AK');
  }
  return marks.join(' ');
}

/** A key of the key list (FR-15): the alternate and inversion keys. */
export interface KeyLine {
  id: string;
  kind: 'AK' | 'IE';
  /** The logical names of its attributes, or the IDs not found. */
  attributes: string[];
}

export function keyLines(entity: Entity): KeyLine[] {
  const name = (id: string) =>
    entity.attributes.find((attribute) => attribute.id === id)?.name ?? id;
  return (entity.keys ?? []).flatMap((key) =>
    key.kind === 'primary'
      ? []
      : [
          {
            id: key.id,
            kind: key.kind === 'alternate' ? ('AK' as const) : ('IE' as const),
            attributes: key.attributes.map(name),
          },
        ],
  );
}

/** One row of the relationship list (FR-15, P-37). */
export interface RelationshipLine {
  id: string;
  /** The selected entity's part in it. */
  role: '부모' | '자식' | '재귀';
  kind: '식별' | '비식별' | '다대다';
  /** The entity at the other end (the entity itself for a recursive one). */
  other: string;
  otherName: string;
  verb: string;
}

const kindText = {
  identifying: '식별',
  'non-identifying': '비식별',
  'many-to-many': '다대다',
} as const;

/**
 * The relationships the entity is the parent or the child of, in the
 * model's order, whatever the names setting; those whose other end is
 * missing are left out (P-37).
 */
export function relationshipLines(
  model: ReadonlyModel,
  entity: string,
  names: Names,
): RelationshipLine[] {
  const entities = new Map(
    model.entities.map((item) => [item.data.id, item.data]),
  );
  const lines: RelationshipLine[] = [];
  for (const { data } of model.relationships) {
    if (data.parent !== entity && data.child !== entity) continue;
    const role =
      data.parent === data.child
        ? '재귀'
        : data.parent === entity
          ? '부모'
          : '자식';
    const other = role === '자식' ? data.parent : data.child;
    const found = entities.get(other);
    if (found === undefined) continue;
    const verb =
      role === '자식'
        ? data.verbPhrase?.childToParent
        : data.verbPhrase?.parentToChild;
    lines.push({
      id: data.id,
      role,
      kind: kindText[data.kind],
      other,
      otherName: entityName(found, names),
      verb: verb ?? '',
    });
  }
  return lines;
}

/** The areas that list the entity, in tree order (FR-15, P-38). */
export function areasHolding(
  model: ReadonlyModel,
  entity: string,
): { id: string; name: string }[] {
  return areasInTreeOrder(model)
    .filter((area) => area.entities.includes(entity))
    .map((area) => ({ id: area.id, name: area.name }));
}

/** Errors first, then warnings, each in the core's order (FR-15). */
export function orderedIssues(issues: readonly Issue[]): Issue[] {
  return [
    ...issues.filter((issue) => issue.severity === 'error'),
    ...issues.filter((issue) => issue.severity !== 'error'),
  ];
}

/** Where an issue is: `<file>:<line>:<column>`, or `<file>` without a place. */
export const issuePlace = (issue: Issue): string =>
  issue.line === undefined
    ? issue.file
    : `${issue.file}:${issue.line}:${issue.column ?? 1}`;

export const severityText = (issue: Issue): string =>
  issue.severity === 'error' ? '오류' : '경고';
