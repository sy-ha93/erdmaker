import type { DataType, ReferentialAction } from '../model/types.js';
import type {
  DdlDialect,
  DdlForeignKey,
  DdlNameKind,
  DdlTable,
  DdlTypeMapping,
} from './types.js';

/**
 * A fault of the dialect while the export runs (FR-02, decision 41): its
 * message is the whole `internal` issue. Thrown by the wrapped functions
 * only and caught by `exportDdl`, so it never leaves the export.
 */
export class DialectFault {
  constructor(readonly message: string) {}
}

/** The members of `DdlDialect`, in the order of the interface (FR-02). */
const MEMBERS = [
  'id',
  'identifierLimit',
  'commentLimit',
  'nameGroups',
  'nameKey',
  'identifierProblem',
  'mapType',
  'foreignKeyType',
  'comparableType',
  'referentialAction',
  'createTable',
  'addForeignKey',
] as const;

type Member = (typeof MEMBERS)[number];

const DBMS = /^[a-z][a-z0-9]*$/;
const KINDS: ReadonlySet<unknown> = new Set<DdlNameKind>([
  'table',
  'primaryKey',
  'uniqueKey',
  'index',
  'foreignKey',
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 1;

const isText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '';

/** The value of `check` when it holds, `undefined` (malformed) otherwise. */
type Check = (value: unknown) => { value: unknown } | undefined;

const kept = (value: unknown) => ({ value });

/** The checks of the members that are not functions, by member. */
const SHAPES: Partial<Record<Member, Check>> = {
  id: (value) =>
    typeof value === 'string' && DBMS.test(value) ? kept(value) : undefined,
  identifierLimit: (value) => {
    if (!isObject(value)) return undefined;
    const { max, unit } = value;
    return isCount(max) && (unit === 'bytes' || unit === 'characters')
      ? kept({ max, unit })
      : undefined;
  },
  commentLimit: (value) => {
    if (value === undefined) return kept(undefined);
    if (!isObject(value)) return undefined;
    const { table, column } = value;
    return isCount(table) && isCount(column)
      ? kept({ table, column })
      : undefined;
  },
  nameGroups: (value) => {
    if (!Array.isArray(value)) return undefined;
    const groups: { within: 'schema' | 'table'; kinds: DdlNameKind[] }[] = [];
    for (let i = 0; i < value.length; i += 1) {
      const group: unknown = value[i];
      if (!isObject(group)) return undefined;
      const { within, kinds } = group;
      if (within !== 'schema' && within !== 'table') return undefined;
      if (!Array.isArray(kinds)) return undefined;
      const copy: DdlNameKind[] = [];
      for (let j = 0; j < kinds.length; j += 1) {
        const kind: unknown = kinds[j];
        if (!KINDS.has(kind)) return undefined;
        copy.push(kind as DdlNameKind);
      }
      groups.push({ within, kinds: copy });
    }
    return kept(groups);
  },
};

/** What each function must return (FR-02), as a copy; `undefined` when it does not. */
const RESULTS = {
  nameKey: (value: unknown) =>
    typeof value === 'string' ? kept(value) : undefined,
  identifierProblem: (value: unknown) =>
    value === undefined || typeof value === 'string' ? kept(value) : undefined,
  mapType: (value: unknown) => {
    if (!isObject(value)) return undefined;
    const { text, note, keyable, unsupported } = value;
    if (text === undefined) {
      return typeof unsupported === 'string'
        ? kept({ unsupported })
        : undefined;
    }
    if (!isText(text)) return undefined;
    if (note !== undefined && typeof note !== 'string') return undefined;
    if (keyable !== undefined && keyable !== false) return undefined;
    const mapping: { text: string; keyable?: false; note?: string } = { text };
    if (keyable === false) mapping.keyable = false;
    if (note !== undefined) mapping.note = note;
    return kept(mapping);
  },
  foreignKeyType: (value: unknown) => {
    if (!isObject(value)) return undefined;
    const { text, identity } = value;
    if (!isText(text)) return undefined;
    if (identity === undefined) return kept({ text });
    return identity === true ? kept({ text, identity }) : undefined;
  },
  comparableType: (value: unknown) =>
    typeof value === 'string' ? kept(value) : undefined,
  referentialAction: (value: unknown) => {
    if (value === undefined) return kept(undefined);
    if (!isObject(value)) return undefined;
    const { text, note } = value;
    if (!isText(text)) return undefined;
    if (note === undefined) return kept({ text });
    return typeof note === 'string' ? kept({ text, note }) : undefined;
  },
  createTable: (value: unknown) => statements(value),
  addForeignKey: (value: unknown) => statements(value),
} as const;

type FunctionName = keyof typeof RESULTS;

function statements(value: unknown): { value: unknown } | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const one: unknown = value[i];
    if (!isText(one)) return undefined;
    out.push(one);
  }
  return kept(out);
}

/** `check(value)`, with a throw (a getter, a Proxy) as malformed. */
function checkSafely(check: Check, value: unknown) {
  try {
    return check(value);
  } catch {
    return undefined;
  }
}

/** `dialect[member]`, or `undefined` read as a fault when reading throws. */
function read(
  dialect: unknown,
  member: Member,
): { value: unknown } | undefined {
  if (!isObject(dialect)) return undefined;
  try {
    return kept(dialect[member]);
  } catch {
    return undefined;
  }
}

/**
 * The dialect after its check (FR-02, the start of FR-01): its values
 * copied, and functions that call the dialect's, check what it returns
 * and turn a throw or an unexpected value into a `DialectFault`. The rest
 * of the export calls the dialect only through these.
 */
export type CheckedDialect = DdlDialect;

/**
 * Checks `dialect` member by member in the order of the interface: the
 * first that is malformed (or throws when read) is named. Otherwise the
 * checked dialect.
 */
export function checkDialect(
  dialect: unknown,
): { dialect: CheckedDialect } | { malformed: Member } {
  const values = new Map<Member, unknown>();
  for (const member of MEMBERS) {
    const found = read(dialect, member);
    const shape = SHAPES[member];
    const checked =
      found === undefined
        ? undefined
        : shape === undefined
          ? typeof found.value === 'function'
            ? found
            : undefined
          : checkSafely(shape, found.value);
    if (checked === undefined) return { malformed: member };
    values.set(member, checked.value);
  }
  const call = (name: FunctionName, args: unknown[]): unknown => {
    const fn = values.get(name) as (...given: unknown[]) => unknown;
    let value: unknown;
    try {
      value = fn.apply(dialect, args);
    } catch {
      throw new DialectFault(`DDL export failed: ${name} threw`);
    }
    let answer: { value: unknown } | undefined;
    try {
      answer = RESULTS[name](value);
    } catch {
      answer = undefined;
    }
    if (answer === undefined) {
      throw new DialectFault(
        `DDL export failed: ${name} returned an unexpected value`,
      );
    }
    return answer.value;
  };
  const checked: CheckedDialect = {
    id: values.get('id') as string,
    identifierLimit: values.get(
      'identifierLimit',
    ) as CheckedDialect['identifierLimit'],
    nameGroups: values.get('nameGroups') as CheckedDialect['nameGroups'],
    nameKey: (name: string) => call('nameKey', [name]) as string,
    identifierProblem: (name, kind) =>
      call('identifierProblem', [name, kind]) as string | undefined,
    mapType: (type: DataType) => call('mapType', [type]) as DdlTypeMapping,
    foreignKeyType: (text: string) =>
      call('foreignKeyType', [text]) as { text: string; identity?: true },
    comparableType: (text: string) => call('comparableType', [text]) as string,
    referentialAction: (
      action: ReferentialAction,
      on: 'delete' | 'update',
      selfReference: boolean,
    ) =>
      call('referentialAction', [action, on, selfReference]) as
        { text: string; note?: string } | undefined,
    createTable: (table: DdlTable) => call('createTable', [table]) as string[],
    addForeignKey: (foreignKey: DdlForeignKey) =>
      call('addForeignKey', [foreignKey]) as string[],
  };
  const commentLimit = values.get(
    'commentLimit',
  ) as CheckedDialect['commentLimit'];
  if (commentLimit !== undefined) {
    return { dialect: { ...checked, commentLimit } };
  }
  return { dialect: checked };
}
