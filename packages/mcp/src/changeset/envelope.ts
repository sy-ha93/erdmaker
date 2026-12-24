import type { Changeset } from './types.js';

export type Parsed =
  { ok: true; changeset: Changeset } | { ok: false; message: string };

type Kind = 'string' | 'object' | 'objects';

/** The keys of a changeset in the order of the table of FR-03; `version` is checked first, on its own. */
const KEYS: readonly { key: keyof Changeset; kind?: Kind; required?: true }[] =
  [
    { key: 'version' },
    { key: 'model', kind: 'string', required: true },
    { key: 'title', kind: 'string' },
    { key: 'description', kind: 'string' },
    { key: 'createdAt', kind: 'string', required: true },
    { key: 'updatedAt', kind: 'string' },
    { key: 'author', kind: 'object' },
    { key: 'commands', kind: 'objects', required: true },
    { key: 'generated', kind: 'objects' },
    { key: 'generatedKeys', kind: 'objects' },
    { key: 'expectedKeys', kind: 'objects' },
    { key: 'ext', kind: 'object' },
  ];

const KNOWN = new Set<string>(KEYS.map(({ key }) => key));

const AUTHOR_KEYS = ['tool', 'toolVersion', 'client', 'clientVersion'];
const GENERATED_KEYS = [
  'entity',
  'attribute',
  'relationship',
  'parentAttribute',
];
const GENERATED_KEY_KEYS = ['entity', 'key', 'kind'];

const KIND_WORDS: Record<Kind, string> = {
  string: 'a string',
  object: 'an object',
  objects: 'a list of objects',
};

type Plain = Record<string, unknown>;

const isObject = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function hasKind(value: unknown, kind: Kind, key: string): boolean {
  if (kind === 'string') return typeof value === 'string';
  if (kind === 'object') return isObject(value);
  if (!Array.isArray(value)) return false;
  // The items of generated and generatedKeys are checked after every key (FR-03 (4)).
  return (
    key === 'generated' || key === 'generatedKeys' || value.every(isObject)
  );
}

/** An object with exactly `keys`, each of them text. */
function isRecordItem(value: unknown, keys: readonly string[]): boolean {
  if (!isObject(value)) return false;
  const own = Object.keys(value);
  return (
    own.length === keys.length &&
    keys.every(
      (key) => Object.hasOwn(value, key) && typeof value[key] === 'string',
    )
  );
}

/** The first problem of the record list `list`, by index. */
function recordProblem(
  list: unknown,
  name: string,
  keys: readonly string[],
): string | undefined {
  if (!Array.isArray(list)) return undefined;
  const at = list.findIndex((item) => !isRecordItem(item, keys));
  if (at === -1) return undefined;
  const words = `${keys.slice(0, -1).join(', ')} and ${keys[keys.length - 1]}`;
  return `${name}[${at}] must be an object with ${words}`;
}

/** The first problem of `expectedKeys`, a list of objects. */
function expectedProblem(list: unknown): string | undefined {
  if (!Array.isArray(list)) return undefined;
  const at = list.findIndex(
    (item: Plain) =>
      Object.keys(item).length !== 4 ||
      typeof item.kind !== 'string' ||
      typeof item.entity !== 'string' ||
      typeof item.key !== 'string' ||
      !Array.isArray(item.attributes) ||
      !item.attributes.every((id) => typeof id === 'string'),
  );
  return at === -1
    ? undefined
    : `expectedKeys[${at}] must be an object with entity, key, kind and attributes`;
}

/** The first problem inside `author`, which is an object. */
function authorProblem(author: Plain): string | undefined {
  const unknown = Object.keys(author).find((key) => !AUTHOR_KEYS.includes(key));
  if (unknown !== undefined) return `unknown key "author.${unknown}"`;
  const wrong = AUTHOR_KEYS.find(
    (key) => Object.hasOwn(author, key) && typeof author[key] !== 'string',
  );
  return wrong === undefined ? undefined : `author.${wrong} must be a string`;
}

/** The first problem of the keys of `value` (FR-03 (4)). */
function keyProblem(value: Plain): string | undefined {
  const unknown = Object.keys(value).find((key) => !KNOWN.has(key));
  if (unknown !== undefined) return `unknown key "${unknown}"`;
  for (const { key, kind, required } of KEYS) {
    if (kind === undefined) continue;
    if (!Object.hasOwn(value, key)) {
      if (required) return `${key} is missing`;
      continue;
    }
    const item = value[key];
    if (!hasKind(item, kind, key)) return `${key} must be ${KIND_WORDS[kind]}`;
    if (key === 'author') {
      const problem = authorProblem(item as Plain);
      if (problem !== undefined) return problem;
    }
  }
  return (
    recordProblem(value.generated, 'generated', GENERATED_KEYS) ??
    recordProblem(value.generatedKeys, 'generatedKeys', GENERATED_KEY_KEYS) ??
    expectedProblem(value.expectedKeys)
  );
}

/**
 * Reads and checks the text of the changeset `id` for the model whose
 * `model.yaml` id is `modelId`, in the order of FR-03: (1) JSON (2) an
 * object (3) `version` (4) the keys (5) `model`. The commands are only
 * checked to be objects; the core checks them when they run.
 */
export function parseChangeset(
  text: string,
  id: string,
  modelId: string,
): Parsed {
  const refuse = (message: string): Parsed => ({ ok: false, message });
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refuse(`Changeset ${id} is not JSON`);
  }
  if (!isObject(value)) return refuse(`Changeset ${id} is not an object`);
  if (value.version !== 1) {
    const shown = Object.hasOwn(value, 'version')
      ? JSON.stringify(value.version)
      : 'none';
    return refuse(
      `Changeset ${id} has version ${shown}; this server reads version 1`,
    );
  }
  const problem = keyProblem(value);
  if (problem !== undefined) return refuse(`Changeset ${id}: ${problem}`);
  if (value.model !== modelId) {
    return refuse(
      `Changeset ${id} is for model "${value.model as string}", not "${modelId}"`,
    );
  }
  return { ok: true, changeset: value as unknown as Changeset };
}

/**
 * The text of a changeset file (FR-03): the keys in the order of the table,
 * absent optional keys left out but `generated` and `generatedKeys` always
 * there, `JSON.stringify(…, null, 2)` and one line break. The commands and
 * `ext` keep the order of their keys.
 */
export function serializeChangeset(changeset: Changeset): string {
  const ordered: Plain = {};
  for (const { key } of KEYS) {
    const value =
      key === 'generated' || key === 'generatedKeys'
        ? (changeset[key] ?? [])
        : changeset[key];
    if (value !== undefined) ordered[key] = value;
  }
  return `${JSON.stringify(ordered, null, 2)}\n`;
}
