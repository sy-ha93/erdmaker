import { compareCodeUnits } from '../compare.js';
import type { ReadonlyModel } from '../model/types.js';
import { createFacts } from '../docs/facts.js';

export interface MermaidOptions {
  /** The names shown first; the other names are the comments. `logical` when not given. */
  names?: 'logical' | 'physical';
  /** The DBMS of the types when `names` is `physical`; the model's first target when not given. */
  dialect?: 'mysql' | 'postgresql';
}

/** What Mermaid takes as one word of an attribute; the rest becomes `_`. */
const word = (text: string): string => {
  const kept = text.replace(/[^\p{L}\p{N}_\-[\]()]+/gu, '_');
  // A word that starts with `PK` and no ASCII letter after it is read as the sign of a key.
  return /^[\p{L}_]/u.test(kept) && !/^(?:PK|FK|UK)\b/i.test(kept)
    ? kept
    : `_${kept}`;
};

/** A quoted text: Mermaid has no escape for a quote. */
const quoted = (text: string): string =>
  `"${text.replaceAll('"', "'").replace(/\s+/g, ' ').trim()}"`;

/**
 * The model as a Mermaid `erDiagram` (F15), to paste in a document. A
 * picture, not a store: lengths' commas, spaces in names and what Mermaid
 * has no sign for are written as near as it can.
 */
export function exportMermaid(
  model: ReadonlyModel,
  { names = 'logical', dialect }: MermaidOptions = {},
): string {
  const facts = createFacts(model, dialect);
  const logical = names === 'logical';
  const entities = facts.entities.filter(({ scope }) =>
    logical ? scope !== 'physical' : scope !== 'logical',
  );
  const lines = ['erDiagram'];
  const shown = new Set<string>();
  for (const entity of entities) {
    shown.add(entity.id);
    const title = logical ? entity.name : entity.physicalName;
    lines.push(`  ${quoted(entity.id)}[${quoted(title || entity.id)}] {`);
    for (const attribute of entity.attributes) {
      if (attribute.scope === (logical ? 'physical' : 'logical')) continue;
      const type = logical ? attribute.type : attribute.physicalType;
      const keys = [
        ...(attribute.primary ? ['PK'] : []),
        ...(attribute.foreign ? ['FK'] : []),
        ...(attribute.unique ? ['UK'] : []),
      ].join(', ');
      const own = logical ? attribute.name : attribute.physicalName;
      const other = logical ? attribute.physicalName : attribute.name;
      lines.push(
        `    ${word(type || 'unknown')} ${word(own)}${keys && ` ${keys}`}${other && ` ${quoted(other)}`}`,
      );
    }
    lines.push('  }');
  }
  const links = model.relationships
    .map(({ data }) => data)
    .filter(({ scope }) => scope !== (logical ? 'physical' : 'logical'))
    .sort((a, b) => compareCodeUnits(a.id, b.id));
  for (const link of links) {
    if (!shown.has(link.parent) || !shown.has(link.child)) continue;
    const {
      parent = 'one',
      child = 'zero-or-more',
      count,
    } = link.cardinality ?? {};
    const many = link.kind === 'many-to-many';
    // Not a foreign key: the entity that resolves it stands for it.
    if (many && !logical) continue;
    const left = many ? '}o' : parent === 'one' ? '||' : '|o';
    const right = many
      ? 'o{'
      : child === 'zero-or-more'
        ? 'o{'
        : child === 'one-or-more'
          ? '|{'
          : child === 'zero-or-one'
            ? 'o|'
            : count === 1
              ? '||'
              : '|{';
    const line = link.kind === 'identifying' ? '--' : '..';
    lines.push(
      `  ${quoted(link.parent)} ${left}${line}${right} ${quoted(link.child)} : ${quoted(link.verbPhrase?.parentToChild ?? link.name ?? '')}`,
    );
  }
  for (const { data } of model.subtypes) {
    if (data.scope === (logical ? 'physical' : 'logical')) continue;
    if (!shown.has(data.supertype)) continue;
    for (const { entity } of data.members) {
      if (!shown.has(entity)) continue;
      lines.push(
        `  ${quoted(data.supertype)} ||--o| ${quoted(entity)} : ${quoted('')}`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}
