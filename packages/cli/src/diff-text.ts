import type {
  DiffChange,
  DiffCount,
  DiffField,
  DiffItem,
  DiffKind,
  DiffPart,
  ModelDiff,
  ProjectDiff,
} from '@erdmaker/core';

const MARK: Record<DiffChange, string> = {
  added: '+',
  removed: '-',
  modified: '~',
};

const WORDS: Record<DiffKind, [one: string, many: string]> = {
  model: ['model', 'models'],
  entity: ['entity', 'entities'],
  relationship: ['relationship', 'relationships'],
  subtype: ['subtype cluster', 'subtype clusters'],
  'subject-area': ['subject area', 'subject areas'],
  word: ['word', 'words'],
  term: ['term', 'terms'],
  domain: ['domain', 'domains'],
};

const counted = (n: number, [one, many]: [string, string]) =>
  `${n} ${n === 1 ? one : many}`;

function countText(count: DiffCount, words: [string, string]): string[] {
  return (['added', 'removed', 'modified'] as const)
    .filter((change) => count[change] > 0)
    .map(
      (change) =>
        `${counted(count[change], words)} ${change === 'modified' ? 'changed' : change}`,
    );
}

/** `1 entity added, 2 attributes changed (1 type)`. */
export function summaryOf({ items, counts }: ModelDiff): string {
  if (items.length === 0) return 'no differences';
  const attributes = countText(counts.attribute, ['attribute', 'attributes']);
  if (counts.attributeType > 0) {
    attributes[attributes.length - 1] += ` (${counts.attributeType} type)`;
  }
  const kinds = Object.keys(WORDS) as DiffKind[];
  return kinds
    .flatMap((kind) => [
      ...countText(counts[kind], WORDS[kind]),
      ...(kind === 'entity'
        ? [...attributes, ...countText(counts.key, ['key', 'keys'])]
        : []),
    ])
    .join(', ');
}

/** The most characters of a value shown. */
const VALUE_LIMIT = 120;

function valueText(value: DiffField['before'], field: string): string {
  if (value === undefined) return '(none)';
  let text: string;
  if (
    field === 'type' &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    const { base, length, precision, scale } = value;
    const args = [length ?? precision, scale].filter((x) => x !== undefined);
    text = `${String(base)}${args.length > 0 ? `(${args.join(',')})` : ''}`;
  } else {
    text = typeof value === 'string' ? value : JSON.stringify(value);
  }
  const chars = [...text];
  return chars.length > VALUE_LIMIT
    ? `${chars.slice(0, VALUE_LIMIT).join('')}…`
    : text;
}

const named = ({ id, name }: DiffPart) =>
  name === '' || name === id ? id : `${id} "${name}"`;

/** Whether two lists hold the same items: then only their order differs. */
const sameMembers = (a: DiffField['before'], b: DiffField['before']) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  a.every((item) => b.includes(item));

const fieldLine = ({ field, before, after }: DiffField) =>
  field === 'attributes' && sameMembers(before, after)
    ? 'attribute order changed'
    : `${field}: ${valueText(before, field)} -> ${valueText(after, field)}`;

export function itemLines(item: DiffItem): string[] {
  const lines = [`${MARK[item.change]} ${WORDS[item.kind][0]} ${named(item)}`];
  if (item.change !== 'modified') {
    if (item.kind === 'entity') {
      lines[0] += ` (${counted(item.attributes.length, ['attribute', 'attributes'])})`;
    }
    return lines;
  }
  for (const field of item.fields) lines.push(`    ${fieldLine(field)}`);
  const parts = (label: string, list: DiffPart[]) => {
    for (const part of list) {
      lines.push(`  ${MARK[part.change]} ${label} ${named(part)}`);
      for (const field of part.fields) lines.push(`      ${fieldLine(field)}`);
    }
  };
  parts('attribute', item.attributes);
  parts('key', item.keys);
  return lines;
}

/** The summary of each model and its details under it. */
export function diffLines({ models }: ProjectDiff): string[] {
  const several = models.length > 1;
  return models.flatMap(({ id, change, diff }, n) => {
    const whole = change === 'both' ? '' : `model ${change}, `;
    return [
      ...(n > 0 ? [''] : []),
      `${several ? `${id}: ` : 'Summary: '}${whole}${summaryOf(diff)}`,
      ...diff.items.flatMap(itemLines),
    ];
  });
}
