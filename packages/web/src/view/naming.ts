import {
  checkNaming,
  namingFor,
  type Command,
  type Naming,
  type NamingReport,
  type NamingViolation,
  type ReadonlyModel,
} from '@erdmaker/core';
import type { FieldEdit } from './edit-commands';
import type { Attribute, Entity } from './names';

/** A name the dictionary gives: a term, or words put together. */
export type Candidate = Naming['candidates'][number];

/** Whether there is a word or a term to judge names by. */
export const hasDictionary = (model: ReadonlyModel): boolean =>
  model.dictionaries.some(
    ({ data }) =>
      (data.words?.length ?? 0) > 0 || (data.terms?.length ?? 0) > 0,
  );

const reports = new WeakMap<ReadonlyModel, NamingReport | null>();

/** The model's naming report, made once; `null` with no word and no term. */
export function namingReport(model: ReadonlyModel): NamingReport | null {
  let report = reports.get(model);
  if (report === undefined) {
    report = hasDictionary(model) ? checkNaming(model) : null;
    reports.set(model, report);
  }
  return report;
}

const countsByReport = new WeakMap<NamingReport, ReadonlyMap<string, number>>();

/** How many violations an entity's attributes have, for its box's mark. */
export function violationCount(model: ReadonlyModel, entity: string): number {
  const report = namingReport(model);
  if (report === null) return 0;
  let counts = countsByReport.get(report);
  if (counts === undefined) {
    const made = new Map<string, number>();
    for (const { entity: id } of report.violations) {
      if (id !== undefined) made.set(id, (made.get(id) ?? 0) + 1);
    }
    countsByReport.set(report, made);
    counts = made;
  }
  return counts.get(entity) ?? 0;
}

const migrated = (attribute: Attribute) =>
  (attribute.migratedFrom?.length ?? 0) > 0;

/** What a candidate would set; the domain never on a migrated attribute (F04). */
function wanted(entity: Entity, attribute: Attribute, candidate: Candidate) {
  const scope = attribute.scope ?? entity.scope;
  return {
    term: candidate.term,
    physical: scope === 'logical' ? undefined : candidate.physicalName,
    domain: migrated(attribute) ? undefined : candidate.domain,
  };
}

/** The attribute made what the dictionary says, whatever it has now; `null` when it is already. */
export function followCommand(
  entity: Entity,
  attribute: Attribute,
  candidate: Candidate,
): Command | null {
  const to = wanted(entity, attribute, candidate);
  const set = {
    ...(to.term !== undefined && to.term !== attribute.term
      ? { term: to.term }
      : {}),
    ...(to.domain !== undefined && to.domain !== attribute.domain
      ? { domain: to.domain }
      : {}),
    ...(to.physical !== undefined && to.physical !== attribute.physical?.name
      ? { physical: { name: to.physical } }
      : {}),
  };
  if (Object.keys(set).length === 0) return null;
  return {
    type: 'attribute.update',
    entity: entity.id,
    id: attribute.id,
    set,
    // The format holds a domain or a type of its own, not both.
    ...('domain' in set && attribute.type !== undefined
      ? {
          unset: [
            'type' as const,
            ...(attribute.physical?.types === undefined
              ? []
              : (['physical.types'] as const)),
          ],
        }
      : 'domain' in set && attribute.physical?.types !== undefined
        ? { unset: ['physical.types'] as const }
        : {}),
  };
}

/** The one name the dictionary gives `name`, or `undefined` with none or several. */
function only(model: ReadonlyModel, name: string): Candidate | undefined {
  const { candidates, truncated } = namingFor(model, { name });
  return candidates.length === 1 && !truncated ? candidates[0] : undefined;
}

/**
 * A new logical name's command with what the dictionary says of that name:
 * the term, the physical name and the domain. A physical name is filled only
 * where there is none: the column may be in a live database. A domain is, too,
 * where the dictionary gave the old name's; a type someone wrote stays. The
 * check tells of what then differs, with a button.
 * Several candidates fill nothing: the user picks one.
 */
export function withNaming(
  model: ReadonlyModel,
  entity: Entity,
  attribute: Attribute,
  edit: FieldEdit,
): FieldEdit {
  const command = edit.command;
  if (command?.type !== 'attribute.update') return edit;
  const name = command.set?.name;
  if (name === undefined) return edit;
  const found = only(model, name);
  if (found === undefined) return edit;
  const to = wanted(entity, attribute, found);
  const before = namingFor(model, {
    name: attribute.name,
    ...(attribute.term === undefined ? {} : { term: attribute.term }),
  }).candidates;
  const fillsPhysical =
    to.physical !== undefined && attribute.physical?.name === undefined;
  const fillsDomain =
    to.domain !== undefined &&
    to.domain !== attribute.domain &&
    attribute.type === undefined &&
    // Its own DBMS type would win over the domain's in the DDL.
    attribute.physical?.types === undefined &&
    (attribute.domain === undefined ||
      before.some((candidate) => candidate.domain === attribute.domain));
  // The term of the old name is not the new one's: words made this name.
  const leavesTerm =
    to.term === undefined &&
    attribute.term !== undefined &&
    // As the core compares names: `고객 번호` is `고객번호`.
    namingFor(model, { name: attribute.name }).candidates.some(
      ({ term }) => term === attribute.term,
    );
  // A domain only where there is no type of its own: the format holds one.
  return {
    command: {
      ...command,
      set: {
        ...command.set,
        ...(to.term === undefined ? {} : { term: to.term }),
        ...(fillsPhysical ? { physical: { name: to.physical! } } : {}),
        ...(fillsDomain ? { domain: to.domain! } : {}),
      },
      ...(leavesTerm ? { unset: [...(command.unset ?? []), 'term'] } : {}),
    } as Command,
  };
}

/** The new attribute's command with what the dictionary says of its name. */
export function withNewNaming(
  model: ReadonlyModel,
  entity: Entity,
  command: Command | null,
): Command | null {
  if (command?.type !== 'attribute.create' || command.physical !== undefined) {
    return command;
  }
  const found = only(model, command.name);
  if (found === undefined) return command;
  return {
    ...command,
    ...(found.term === undefined ? {} : { term: found.term }),
    ...(found.domain === undefined ? {} : { domain: found.domain }),
    ...(found.physicalName === undefined || entity.scope === 'logical'
      ? {}
      : { physical: { name: found.physicalName } }),
  } as Command;
}

const quoted = (list: readonly string[], more = 0) =>
  list.map((item) => `"${item}"`).join(', ') + (more > 0 ? ` 외 ${more}` : '');

/** A violation in the screen's words. */
export function violationText(
  model: ReadonlyModel,
  violation: NamingViolation,
): string {
  const { expected } = violation;
  switch (violation.kind) {
    case 'unknown-word': {
      const words = missingWords(violation);
      return words.length === 0
        ? '이름을 사전의 단어로 나누지 못했습니다'
        : `사전에 없는 단어: ${quoted(words.slice(0, 3), words.length - 3)}`;
    }
    case 'term':
      return '이어 둔 용어가 없거나 이름이 용어와 다릅니다';
    case 'abbreviation':
      return expected?.physicalNames === undefined
        ? '용어의 물리명이 단어의 약어와 다릅니다'
        : `물리명이 사전과 다릅니다. 사전: ${quoted(expected.physicalNames, expected.morePhysicalNames)}`;
    case 'domain':
      return `도메인이 사전과 다릅니다. 사전: ${quoted(
        (expected?.domains ?? []).map((id) => domainName(model, id)),
        expected?.moreDomains,
      )}`;
    case 'unassessable':
      return '단어의 약어나 용어의 물리명이 없어 판정하지 못했습니다';
  }
}

/** The parts of the name that are no words, once each. */
export const missingWords = (violation: NamingViolation): string[] => [
  ...new Set(violation.unmatched ?? []),
];

const domainName = (model: ReadonlyModel, id: string) =>
  model.dictionaries
    .flatMap(({ data }) => data.domains ?? [])
    .find((domain) => domain.id === id)?.name ?? id;

/** What puts a violation right at once: a word to add, a name to take, a term to let go. */
export type Fix =
  | { kind: 'word'; name: string }
  | { kind: 'run'; label: string; command: Command };

/** The most candidates offered as buttons. */
const FIX_LIMIT = 5;

export function fixesOf(
  model: ReadonlyModel,
  violation: NamingViolation,
): Fix[] {
  if (violation.kind === 'unknown-word') {
    return missingWords(violation)
      .slice(0, 3)
      .map((name) => ({ kind: 'word', name }));
  }
  const entity = model.entities.find(
    ({ data }) => data.id === violation.entity,
  )?.data;
  const attribute = entity?.attributes.find(
    ({ id }) => id === violation.attribute,
  );
  if (entity === undefined || attribute === undefined) return [];
  if (violation.kind === 'term') {
    return [
      {
        kind: 'run',
        label: '용어 떼기',
        command: {
          type: 'attribute.update',
          entity: entity.id,
          id: attribute.id,
          unset: ['term'],
        },
      },
    ];
  }
  if (violation.kind === 'unassessable') return [];
  const fixes: Fix[] = [];
  for (const candidate of namingFor(model, attribute).candidates) {
    if (fixes.length === FIX_LIMIT) break;
    const command = followCommand(entity, attribute, candidate);
    if (command === null) continue;
    const parts = [
      ...(candidate.physicalName === undefined ? [] : [candidate.physicalName]),
      ...(candidate.domain === undefined || migrated(attribute)
        ? []
        : [domainName(model, candidate.domain)]),
    ];
    fixes.push({
      kind: 'run',
      label: `사전대로: ${parts.join(' · ')}`,
      command,
    });
  }
  return fixes;
}
