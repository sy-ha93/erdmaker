import type { Command } from '../command/types.js';
import type {
  AttributeData,
  DictionaryData,
  EntityData,
  KeyData,
  LayoutData,
  ReadonlyModel,
  SubtypeData,
} from '../model/types.js';

/**
 * Inputs `execute` must refuse with `invalid-command` (spec AC-11, the
 * refused table), each made fresh by `input`. `step` is the step of FR-03
 * that refuses it: `shape` (1), `copy` (2), `type` (3), `schema` (4).
 * `message` is the message as `execute` returns it, one line and cut.
 */
export interface RejectedInput {
  name: string;
  step: 'shape' | 'copy' | 'type' | 'schema';
  input: () => unknown;
  message: string;
  /**
   * The message `readCommand` and `checkCommand` return, before the one-line
   * pass, when it differs from `message`. Phase 5's `execute` must turn it
   * into `message` through `oneLineMessage`.
   */
  raw?: string;
  /** Undoes what `input` changed outside the value (a prototype). */
  cleanup?: () => void;
}

/**
 * Inputs `execute` must take (spec AC-11, the accepted table). `copy` is
 * the plain copy the input layer keeps of it.
 */
export interface AcceptedInput {
  name: string;
  input: () => unknown;
  copy: () => unknown;
}

/** A sample command of each kind and where it starts (spec section 6, "표본 명령"). */
export interface SampleCommand {
  command: Command;
  /** The example model or the empty model. */
  start: 'example' | 'empty';
  /** Commands run on the start model first. */
  before?: readonly Command[];
  /**
   * The data of the items the command touches, by file, made from the
   * model just before the command (after `before`); `null` where no item
   * has that file any more (spec AC-06). Filled in phase by phase.
   */
  items?: (model: ReadonlyModel) => Readonly<Record<string, unknown>>;
}

/** The data of the item at `file` in any list of `model`, the dictionaries included; throws when there is none. */
export function dataAt(model: ReadonlyModel, file: string): unknown {
  for (const list of [
    model.entities,
    model.relationships,
    model.subtypes,
    model.subjectAreas,
    model.layouts,
    model.dictionaries,
  ] as const) {
    for (const item of list) if (item.file === file) return item.data;
  }
  throw new Error(`No item at ${file}`);
}

/** The data at `file` with `fields` put over it. */
const patched = (
  model: ReadonlyModel,
  file: string,
  fields: Record<string, unknown>,
): unknown => ({ ...(dataAt(model, file) as object), ...fields });

const ORDER = 'entities/order.yaml';

/** The order entity of `model`, as plain data. */
const orderOf = (model: ReadonlyModel) => dataAt(model, ORDER) as EntityData;

/** The attributes of order by id, in their order. */
function orderAttributes(model: ReadonlyModel): Map<string, AttributeData> {
  const out = new Map<string, AttributeData>();
  for (const attribute of orderOf(model).attributes) {
    out.set(attribute.id, attribute);
  }
  return out;
}

/** The attributes of order with these ids, in this order. */
const attributesOf = (model: ReadonlyModel, ids: readonly string[]) => {
  const byId = orderAttributes(model);
  return ids.map((id) => byId.get(id)!);
};

/** The key of order with this id. */
const orderKey = (model: ReadonlyModel, id: string): KeyData =>
  orderOf(model).keys!.find((key) => key.id === id)!;

const MAX_VALUES = 600_000;
const MAX_TEXT = 12_000_000;

/** An object `levels` levels deep: `{ a: { a: … {} } }`, the innermost key named `last`. */
export function nested(levels: number, last = 'a'): Record<string, unknown> {
  let value: Record<string, unknown> = {};
  for (let level = 2; level <= levels; level += 1) {
    value = { [level === 2 ? last : 'a']: value };
  }
  return value;
}

/** `{ k0: value, k1: value, … }` with `count` keys. */
export function manyKeys(
  count: number,
  value: unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (let i = 0; i < count; i += 1) out[`k${i}`] = value;
  return out;
}

/** An `entity.create` with this `ext`: the command's own keys are 3 values. */
const withExt = (ext: unknown): Record<string, unknown> => ({
  type: 'entity.create',
  name: 'a',
  ext,
});

/** A Proxy over `target` whose `trap` alone throws. */
function throwingProxy(
  target: object,
  trap: 'get' | 'ownKeys' | 'getOwnPropertyDescriptor',
): object {
  return new Proxy(target, {
    [trap]() {
      throw new Error(`${trap} trap`);
    },
  });
}

class Rows extends Array<unknown> {}

const LONG_KEY = 'k'.repeat(600);

/** The text of `"entity.create"`, `"type"`, `"name"`: the rest of a 12000000 text total goes in `name`. */
const NAME_FOR_TEXT =
  MAX_TEXT - 'type'.length - 'entity.create'.length - 'name'.length;

export const REJECTED_INPUTS: readonly RejectedInput[] = [
  {
    name: 'null',
    step: 'shape',
    input: () => null,
    message: 'command must be an object',
  },
  {
    name: 'an array',
    step: 'shape',
    input: () => [],
    message: 'command must be an object',
  },
  {
    name: 'a string',
    step: 'shape',
    input: () => 'x',
    message: 'command must be an object',
  },
  {
    name: 'a number',
    step: 'shape',
    input: () => 42,
    message: 'command must be an object',
  },
  {
    name: 'undefined',
    step: 'shape',
    input: () => undefined,
    message: 'command must be an object',
  },
  {
    name: 'a function as the command',
    step: 'shape',
    input: () => () => ({ type: 'entity.create', name: 'a' }),
    message: 'command must be an object',
  },
  {
    name: 'a Date as the command',
    step: 'copy',
    input: () => new Date(0),
    message: '/ must be a JSON value',
  },
  {
    name: 'a Date in ext',
    step: 'copy',
    input: () => withExt({ d: new Date(0) }),
    message: '/ext/d must be a JSON value',
  },
  {
    name: 'a function in ext',
    step: 'copy',
    input: () => withExt({ f: () => 1 }),
    message: '/ext/f must be a JSON value',
  },
  {
    name: 'NaN in ext',
    step: 'copy',
    input: () => withExt({ n: NaN }),
    message: '/ext/n must be a JSON value',
  },
  {
    // F02's JSON-value check refuses an integer outside the safe range
    // however it is written; the copy uses the same predicate (FR-03).
    name: 'an unsafe integer in ext',
    step: 'copy',
    input: () => withExt({ n: 2 ** 53 }),
    message: '/ext/n must be a JSON value',
  },
  {
    name: '1e300 in ext',
    step: 'copy',
    input: () => withExt({ n: [1, 1e300] }),
    message: '/ext/n/1 must be a JSON value',
  },
  {
    name: 'an array with a hole',
    step: 'copy',
    // eslint-disable-next-line no-sparse-arrays
    input: () => withExt({ a: [1, , 2] }),
    message: '/ext/a/1 must be a JSON value',
  },
  {
    name: 'undefined in an array',
    step: 'copy',
    input: () => withExt({ a: [undefined] }),
    message: '/ext/a/0 must be a JSON value',
  },
  {
    name: 'an instance of an Array subclass',
    step: 'copy',
    input: () => withExt({ a: Rows.from([1]) }),
    message: '/ext/a must be a JSON value',
  },
  {
    name: 'an array whose index 0 is a getter',
    step: 'copy',
    input: () =>
      withExt({
        a: Object.defineProperty([], 0, { get: () => 1, enumerable: true }),
      }),
    message: '/ext/a/0 must be a JSON value',
  },
  {
    name: 'an array that inherits its index 0 from the prototype',
    step: 'copy',
    input: () => {
      Object.defineProperty(Array.prototype, 0, {
        value: 'inherited',
        configurable: true,
        writable: true,
      });
      const a: unknown[] = [];
      a.length = 1;
      return withExt({ a });
    },
    message: '/ext/a/0 must be a JSON value',
    cleanup: () => {
      delete (Array.prototype as unknown as Record<number, unknown>)[0];
    },
  },
  {
    name: 'a command whose get trap throws',
    step: 'copy',
    input: () => throwingProxy({ type: 'entity.create', name: 'a' }, 'get'),
    message: '/type must be a JSON value',
  },
  {
    name: 'a command whose ownKeys trap throws',
    step: 'copy',
    input: () => throwingProxy({ type: 'entity.create', name: 'a' }, 'ownKeys'),
    message: '/ must be a JSON value',
  },
  {
    name: 'a command whose descriptor trap throws',
    step: 'copy',
    input: () =>
      throwingProxy(
        { type: 'entity.create', name: 'a' },
        'getOwnPropertyDescriptor',
      ),
    message: '/ must be a JSON value',
  },
  {
    name: 'an ext whose get trap throws',
    step: 'copy',
    input: () => withExt(throwingProxy({ a: 1 }, 'get')),
    message: '/ext/a must be a JSON value',
  },
  {
    name: 'an ext whose ownKeys trap throws',
    step: 'copy',
    input: () => withExt(throwingProxy({ a: 1 }, 'ownKeys')),
    message: '/ext must be a JSON value',
  },
  {
    name: 'an ext whose descriptor trap throws',
    step: 'copy',
    input: () => withExt(throwingProxy({ a: 1 }, 'getOwnPropertyDescriptor')),
    message: '/ext must be a JSON value',
  },
  {
    name: 'an ext that holds itself',
    step: 'copy',
    input: () => {
      const ext: Record<string, unknown> = {};
      ext.self = ext;
      return withExt(ext);
    },
    message: 'command is nested more than 32 levels deep',
  },
  {
    name: '33 levels',
    step: 'copy',
    // The command is level 1, `ext` level 2, its innermost object level 33.
    input: () => withExt(nested(32)),
    message: 'command is nested more than 32 levels deep',
  },
  {
    name: '600001 values',
    step: 'copy',
    input: () => withExt(manyKeys(MAX_VALUES - 2, 0)),
    message: 'command has more than 600000 values',
  },
  {
    name: '4000001 characters of text',
    step: 'copy',
    input: () => ({
      type: 'entity.create',
      name: 'n'.repeat(NAME_FOR_TEXT + 1),
    }),
    message: 'command has more than 12000000 characters of text',
  },
  {
    name: '600001 keys whose values are all undefined',
    step: 'copy',
    input: () => withExt(manyKeys(MAX_VALUES - 2, undefined)),
    message: 'command has more than 600000 values',
  },
  {
    name: 'too many values, then a Date',
    step: 'copy',
    input: () => withExt({ ...manyKeys(MAX_VALUES - 2, 0), d: new Date(0) }),
    message: 'command has more than 600000 values',
  },
  {
    name: 'the container at level 33 is also the 600001st value',
    step: 'copy',
    // type, name, ext, 99967 keys, then the 31 keys down to level 33.
    input: () =>
      withExt({ ...manyKeys(MAX_VALUES + 1 - 3 - 31, 0), deep: nested(31) }),
    message: 'command is nested more than 32 levels deep',
  },
  {
    name: 'no type',
    step: 'type',
    input: () => ({ name: 'a' }),
    message: 'command type must be a string',
  },
  {
    name: 'a type that is not a string',
    step: 'type',
    input: () => ({ type: 1, name: 'a' }),
    message: 'command type must be a string',
  },
  {
    name: 'an unknown type',
    step: 'type',
    input: () => ({ type: 'entity.rename', id: 'a' }),
    message: 'unknown command type "entity.rename"',
  },
  {
    name: 'a type of 100 characters with a line break',
    step: 'type',
    input: () => ({ type: `a\n${'b'.repeat(98)}` }),
    message: `unknown command type "a\\n${'b'.repeat(48)}…"`,
  },
  {
    name: 'a type with a line separator',
    step: 'type',
    input: () => ({ type: 'entity\u2028x' }),
    raw: 'unknown command type "entity\u2028x"',
    message: 'unknown command type "entity\\u{2028}x"',
  },
  {
    name: 'a message longer than 500 code points',
    step: 'copy',
    input: () => withExt({ [LONG_KEY]: () => 1 }),
    message: `${`/ext/${LONG_KEY} must be a JSON value`.slice(0, 500)}…`,
  },
  {
    name: 'an unknown key',
    step: 'schema',
    input: () => ({ type: 'entity.create', name: 'a', foo: 1 }),
    message: '/ must NOT have additional properties',
  },
  {
    name: 'an unknown key in set',
    step: 'schema',
    input: () => ({ type: 'entity.update', id: 'order', set: { id: 'b' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'a missing required key',
    step: 'schema',
    input: () => ({ type: 'entity.create' }),
    message: "/ must have required property 'name'",
  },
  {
    name: 'a missing required key and an unknown key',
    step: 'schema',
    input: () => ({ type: 'attribute.create', entity: 'order', foo: 1 }),
    message: '/ must NOT have additional properties',
  },
  {
    name: 'a name that is not a string',
    step: 'schema',
    input: () => ({ type: 'entity.create', name: 1 }),
    message: '/name must be string',
  },
  {
    name: 'an empty name',
    step: 'schema',
    input: () => ({ type: 'entity.create', name: '' }),
    message: '/name must NOT have fewer than 1 characters',
  },
  {
    name: 'a domain and a data type in a create',
    step: 'schema',
    input: () => ({
      type: 'attribute.create',
      entity: 'order',
      name: 'x',
      domain: 'number',
      dataType: { base: 'string' },
    }),
    message: '/ must NOT be valid',
  },
  {
    name: 'a domain and a type in an update',
    step: 'schema',
    input: () => ({
      type: 'attribute.update',
      entity: 'order',
      id: 'ord_dtm',
      set: { domain: 'number', type: { base: 'string' } },
    }),
    message: '/set must NOT be valid',
  },
  {
    name: 'the same entity twice',
    step: 'schema',
    input: () => ({
      type: 'subjectArea.addEntities',
      id: 'sales',
      entities: ['tag', 'tag'],
    }),
    message:
      '/entities must NOT have duplicate items (items ## 0 and 1 are identical)',
  },
  {
    name: 'an empty batch',
    step: 'schema',
    input: () => ({ type: 'batch', commands: [] }),
    message: '/commands must NOT have fewer than 1 items',
  },
  {
    name: 'a batch of 20001 commands',
    step: 'schema',
    input: () => ({
      type: 'batch',
      commands: Array.from({ length: 20_001 }, () => ({
        type: 'entity.delete',
        id: 'a',
      })),
    }),
    message: '/commands must NOT have more than 20000 items',
  },
  {
    name: 'a batch holding a number',
    step: 'schema',
    input: () => ({ type: 'batch', commands: [1] }),
    message: '/commands/0 must be object',
  },
  {
    name: 'a __proto__ key from JSON.parse',
    step: 'schema',
    input: (): unknown =>
      JSON.parse('{"type":"entity.create","name":"a","__proto__":{"x":1}}'),
    message: '/ must NOT have additional properties',
  },
];

/** `JSON.parse` keeps `__proto__` as an own key, as the copy must. */
const protoExt = (): unknown =>
  JSON.parse('{"type":"entity.create","name":"a","ext":{"__proto__":{"x":1}}}');

export const ACCEPTED_INPUTS: readonly AcceptedInput[] = [
  {
    name: 'exactly 32 levels',
    input: () => withExt(nested(31)),
    copy: () => withExt(nested(31)),
  },
  {
    name: 'exactly 600000 values',
    input: () => withExt(manyKeys(MAX_VALUES - 3, 0)),
    copy: () => withExt(manyKeys(MAX_VALUES - 3, 0)),
  },
  {
    name: 'exactly 12000000 characters of text',
    input: () => ({ type: 'entity.create', name: 'n'.repeat(NAME_FOR_TEXT) }),
    copy: () => ({ type: 'entity.create', name: 'n'.repeat(NAME_FOR_TEXT) }),
  },
  {
    name: 'properties whose value is undefined',
    input: () => ({
      type: 'entity.create',
      name: 'a',
      definition: undefined,
      ext: { x: undefined, y: 1 },
    }),
    copy: () => ({ type: 'entity.create', name: 'a', ext: { y: 1 } }),
  },
  {
    name: 'an array with own properties that are not indexes',
    input: () => ({
      type: 'subjectArea.create',
      name: 'A',
      entities: Object.assign(['product'], { extra: 'address' }),
    }),
    copy: () => ({
      type: 'subjectArea.create',
      name: 'A',
      entities: ['product'],
    }),
  },
  {
    name: 'a __proto__ key in ext from JSON.parse',
    input: protoExt,
    copy: protoExt,
  },
  {
    name: 'an array with a toJSON method',
    input: () => ({
      type: 'subjectArea.create',
      name: 'A',
      entities: Object.assign(['product'], {
        toJSON() {
          return ['address'];
        },
      }),
    }),
    copy: () => ({
      type: 'subjectArea.create',
      name: 'A',
      entities: ['product'],
    }),
  },
];

/** A relationship command `execute` refuses with `invalid-command` (F04 AC-01). */
export interface LinkRejectedInput {
  name: string;
  input: () => unknown;
  message: string;
}

const LINK = { parent: 'a', child: 'b' } as const;

/** The relationship commands F04 AC-01 lists as `invalid-command`, with their messages. */
export const LINK_REJECTED_INPUTS: readonly LinkRejectedInput[] = [
  {
    name: 'kind many-to-many and a cardinality',
    input: () => ({
      type: 'relationship.create',
      kind: 'many-to-many',
      ...LINK,
      cardinality: { child: 'one-or-more' },
    }),
    message: '/ must match "then" schema',
  },
  {
    name: 'kind identifying and cardinality.parent zero-or-one',
    input: () => ({
      type: 'relationship.create',
      kind: 'identifying',
      ...LINK,
      cardinality: { parent: 'zero-or-one' },
    }),
    message: '/ must match "then" schema',
  },
  {
    name: 'child exactly without a count',
    input: () => ({
      type: 'relationship.create',
      kind: 'non-identifying',
      ...LINK,
      cardinality: { child: 'exactly' },
    }),
    message: "/cardinality must have required property 'count'",
  },
  {
    name: 'a count alone',
    input: () => ({
      type: 'relationship.create',
      kind: 'non-identifying',
      ...LINK,
      cardinality: { count: 2 },
    }),
    message: '/cardinality must NOT be valid',
  },
  {
    name: 'many-to-many with rolenames',
    input: () => ({
      type: 'relationship.create',
      kind: 'many-to-many',
      ...LINK,
      rolenames: { id: { name: 'x' } },
    }),
    message: '/ must match "then" schema',
  },
  {
    name: 'a parent in set',
    input: () => ({
      type: 'relationship.update',
      id: 'r',
      set: { parent: 'a' },
    }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'a child in set',
    input: () => ({
      type: 'relationship.update',
      id: 'r',
      set: { child: 'a' },
    }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'an id in set',
    input: () => ({ type: 'relationship.update', id: 'r', set: { id: 'q' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'set.kind many-to-many and set.cardinality',
    input: () => ({
      type: 'relationship.update',
      id: 'r',
      set: { kind: 'many-to-many', cardinality: { parent: 'one' } },
    }),
    message: '/set must match "then" schema',
  },
  {
    name: 'an id in a rolename of an update',
    input: () => ({
      type: 'relationship.update',
      id: 'r',
      rolenames: { id: { name: 'x', id: 'x' } },
    }),
    message: '/rolenames/id must NOT have additional properties',
  },
  {
    name: 'resync false',
    input: () => ({ type: 'relationship.update', id: 'r', resync: false }),
    message: '/resync must be equal to constant',
  },
  {
    name: 'a subtype without members',
    input: () => ({ type: 'subtype.create', supertype: 's', members: [] }),
    message: '/members must NOT have fewer than 1 items',
  },
  {
    name: 'a member without an entity',
    input: () => ({
      type: 'subtype.create',
      supertype: 's',
      members: [{ id: 'x' }],
    }),
    message: "/members/0 must have required property 'entity'",
  },
  {
    name: 'a supertype in the set of a subtype',
    input: () => ({ type: 'subtype.update', id: 't', set: { supertype: 's' } }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'an entity in the set of a member',
    input: () => ({
      type: 'subtype.updateMember',
      subtype: 't',
      id: 'm',
      set: { entity: 'e' },
    }),
    message: '/set must NOT have additional properties',
  },
  {
    name: 'resync false on a member',
    input: () => ({
      type: 'subtype.updateMember',
      subtype: 't',
      id: 'm',
      resync: false,
    }),
    message: '/resync must be equal to constant',
  },
];

const SUBTYPE = 'subtypes/customer_type.yaml';
const CORPORATE = 'entities/corporate_customer.yaml';

/** The example's subtype of `model`. */
const subtypeOf = (model: ReadonlyModel) =>
  dataAt(model, SUBTYPE) as SubtypeData;

/** The example's member entity at `file` without its migrated cust_no and its primary key. */
function withoutCustomer(model: ReadonlyModel, file: string): unknown {
  const { keys, ...rest } = dataAt(model, file) as EntityData;
  const left = (keys ?? []).filter((key) => key.kind !== 'primary');
  return {
    ...rest,
    attributes: rest.attributes.filter((a) => a.id !== 'cust_no'),
    ...(left.length > 0 ? { keys: left } : {}),
  };
}

/** `s` (`id`, PK `[id]`) and `m` without attributes, made by commands on the empty model. */
const SUPERTYPE_S: readonly Command[] = [
  { type: 'entity.create', id: 's', name: 'S' },
  {
    type: 'attribute.create',
    entity: 's',
    id: 'id',
    name: 'ID',
    dataType: { base: 'integer' },
  },
  { type: 'key.create', entity: 's', kind: 'primary', attributes: ['id'] },
  { type: 'entity.create', id: 'm', name: 'M' },
];

/** The entity `id` (named `name`) as a member of `s_type` makes it: `id` from the member `member`. */
const memberEntity = (id: string, name: string, member: string) => ({
  id,
  name,
  attributes: [
    {
      id: 'id',
      name: 'ID',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [{ relationship: member, attribute: 'id' }],
    },
  ],
  keys: [{ id: 'pk', kind: 'primary', attributes: ['id'] }],
});

/** The samples of the six subtype kinds (F04 appendix A). */
const SUBTYPE_SAMPLES: readonly SampleCommand[] = [
  {
    start: 'empty',
    before: SUPERTYPE_S,
    command: {
      type: 'subtype.create',
      supertype: 's',
      members: [{ entity: 'm', discriminatorValue: 'M' }],
      completeness: 'complete',
    },
    items: () => ({
      'subtypes/s_type.yaml': {
        id: 's_type',
        supertype: 's',
        completeness: 'complete',
        members: [{ id: 's_m', entity: 'm', discriminatorValue: 'M' }],
      },
      'entities/m.yaml': memberEntity('m', 'M', 's_m'),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'subtype.update',
      id: 'customer_type',
      set: { exclusivity: 'inclusive' },
    },
    items: (model) => ({
      [SUBTYPE]: patched(model, SUBTYPE, { exclusivity: 'inclusive' }),
    }),
  },
  {
    start: 'example',
    command: { type: 'subtype.delete', id: 'customer_type' },
    items: (model) => ({
      [SUBTYPE]: null,
      'entities/personal_customer.yaml': withoutCustomer(
        model,
        'entities/personal_customer.yaml',
      ),
      [CORPORATE]: withoutCustomer(model, CORPORATE),
    }),
  },
  {
    start: 'empty',
    before: [
      ...SUPERTYPE_S,
      { type: 'subtype.create', supertype: 's', members: [{ entity: 'm' }] },
      { type: 'entity.create', id: 'n', name: 'N' },
    ],
    command: {
      type: 'subtype.addMember',
      subtype: 's_type',
      entity: 'n',
      discriminatorValue: 'N',
      before: 's_m',
    },
    items: () => ({
      'subtypes/s_type.yaml': {
        id: 's_type',
        supertype: 's',
        members: [
          { id: 's_n', entity: 'n', discriminatorValue: 'N' },
          { id: 's_m', entity: 'm' },
        ],
      },
      'entities/n.yaml': memberEntity('n', 'N', 's_n'),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'subtype.updateMember',
      subtype: 'customer_type',
      id: 'customer_is_personal',
      set: { discriminatorValue: 'I' },
    },
    items: (model) => {
      const [personal, corporate] = subtypeOf(model).members;
      return {
        [SUBTYPE]: patched(model, SUBTYPE, {
          members: [{ ...personal, discriminatorValue: 'I' }, corporate],
        }),
      };
    },
  },
  {
    start: 'example',
    command: {
      type: 'subtype.removeMember',
      subtype: 'customer_type',
      id: 'customer_is_corporate',
    },
    items: (model) => ({
      [SUBTYPE]: patched(model, SUBTYPE, {
        members: [subtypeOf(model).members[0]],
      }),
      [CORPORATE]: withoutCustomer(model, CORPORATE),
    }),
  },
];

const STANDARD = 'dictionary/standard.yaml';

/** The dictionary data at `dictionary/standard.yaml`. */
const standardOf = (model: ReadonlyModel) =>
  dataAt(model, STANDARD) as DictionaryData;

/** One sample of each dictionary kind (F05 appendix A). */
const DICTIONARY_SAMPLES: readonly SampleCommand[] = [
  {
    start: 'example',
    command: { type: 'word.create', name: '상품', abbreviation: 'PROD' },
    items: (model) => ({
      [STANDARD]: patched(model, STANDARD, {
        words: [
          ...standardOf(model).words!,
          { id: 'prod', name: '상품', abbreviation: 'PROD' },
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'term.create',
      name: '주문명',
      words: ['ord', 'nm'],
      physicalName: 'ORD_NM',
      domain: 'name',
    },
    items: (model) => ({
      [STANDARD]: patched(model, STANDARD, {
        terms: [
          ...standardOf(model).terms!,
          {
            id: 'ord_nm',
            name: '주문명',
            words: ['ord', 'nm'],
            physicalName: 'ORD_NM',
            domain: 'name',
          },
        ],
      }),
    }),
  },
  {
    // A model with no dictionary: the new dictionary file (F05 FR-01).
    start: 'empty',
    command: {
      type: 'domain.create',
      name: '번호',
      dataType: { base: 'integer' },
      physicalTypes: { postgresql: 'bigint' },
    },
    items: () => ({
      [STANDARD]: {
        domains: [
          {
            id: 'beonho',
            name: '번호',
            type: { base: 'integer' },
            physicalTypes: { postgresql: 'bigint' },
          },
        ],
      },
    }),
  },
  {
    start: 'example',
    command: {
      type: 'word.update',
      id: 'cust',
      set: { definition: '물건을 사는 사람' },
      unset: ['synonyms'],
    },
    items: (model) => ({
      [STANDARD]: patched(model, STANDARD, {
        words: standardOf(model).words!.map((word) => {
          if (word.id !== 'cust') return word;
          const { synonyms: _synonyms, ...rest } = word;
          void _synonyms;
          return { ...rest, definition: '물건을 사는 사람' };
        }),
      }),
    }),
  },
  {
    // Every word of the example is used: one made first (F05 FR-02).
    start: 'empty',
    before: [
      { type: 'word.create', name: '가', abbreviation: 'A' },
      { type: 'word.create', name: '나', abbreviation: 'B' },
    ],
    command: { type: 'word.delete', id: 'a' },
    items: () => ({
      [STANDARD]: { words: [{ id: 'b', name: '나', abbreviation: 'B' }] },
    }),
  },
  {
    start: 'example',
    command: {
      type: 'term.update',
      id: 'cust_no',
      set: { definition: '고객을 가리키는 번호', synonyms: ['고객ID'] },
    },
    items: (model) => ({
      [STANDARD]: patched(model, STANDARD, {
        terms: standardOf(model).terms!.map((term) =>
          term.id === 'cust_no'
            ? {
                ...term,
                definition: '고객을 가리키는 번호',
                synonyms: ['고객ID'],
              }
            : term,
        ),
      }),
    }),
  },
  {
    start: 'empty',
    before: [{ type: 'term.create', name: '가', physicalName: 'A' }],
    command: { type: 'term.delete', id: 'a' },
    // The last term gone: the list goes, the item stays as {} (F05 FR-01).
    items: () => ({ [STANDARD]: {} }),
  },
  {
    start: 'example',
    command: {
      type: 'domain.update',
      id: 'number',
      set: { type: { base: 'decimal', precision: 10 } },
      unset: ['category'],
    },
    items: (model) => ({
      [STANDARD]: patched(model, STANDARD, {
        domains: standardOf(model).domains!.map((domain) => {
          if (domain.id !== 'number') return domain;
          const { category: _category, ...rest } = domain;
          void _category;
          return { ...rest, type: { base: 'decimal', precision: 10 } };
        }),
      }),
    }),
  },
  {
    start: 'empty',
    before: [
      { type: 'word.create', name: '가' },
      {
        type: 'domain.create',
        id: 'd',
        name: '가',
        dataType: { base: 'integer' },
      },
    ],
    command: { type: 'domain.delete', id: 'd' },
    items: () => ({ [STANDARD]: { words: [{ id: 'ga', name: '가' }] } }),
  },
];

const SALES_LAYOUT = 'layouts/sales.json';

/** The samples of the layout commands (F10 FR-03): a new layout and a changed one of each. */
const LAYOUT_SAMPLES: readonly SampleCommand[] = [
  {
    start: 'example',
    command: {
      type: 'layout.placeNodes',
      subjectArea: 'party',
      nodes: { address: { x: 400, y: 60 } },
    },
    items: () => ({
      'layouts/party.json': {
        formatVersion: '0.1',
        subjectArea: 'party',
        nodes: { address: { x: 400, y: 60 } },
      },
    }),
  },
  {
    start: 'example',
    command: {
      type: 'layout.placeNodes',
      subjectArea: 'sales',
      nodes: { order: { x: 400, y: 60 }, customer: { x: 40, y: 60 } },
    },
    items: (model) => {
      const layout = dataAt(model, SALES_LAYOUT) as LayoutData;
      return {
        [SALES_LAYOUT]: {
          ...layout,
          nodes: {
            ...layout.nodes,
            order: { x: 400, y: 60, width: 240 },
            customer: { x: 40, y: 60 },
          },
        },
      };
    },
  },
  {
    start: 'example',
    command: {
      type: 'layout.update',
      subjectArea: 'sales',
      set: { display: { names: 'physical' } },
    },
    items: (model) => ({
      [SALES_LAYOUT]: patched(model, SALES_LAYOUT, {
        display: { level: 'attribute', names: 'physical' },
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'layout.update',
      subjectArea: 'party',
      set: { display: { level: 'key' } },
    },
    items: () => ({
      'layouts/party.json': {
        formatVersion: '0.1',
        subjectArea: 'party',
        display: { level: 'key' },
        nodes: {},
      },
    }),
  },
];

/** One sample or more of each of the 37 kinds (spec section 6, F04 FR-11, F05 appendix A, F10 FR-03), each with its expected items. */
export const SAMPLE_COMMANDS: readonly SampleCommand[] = [
  {
    start: 'example',
    command: { type: 'entity.create', name: '배송', subjectArea: 'sales' },
    items: (model) => ({
      'entities/baesong.yaml': { id: 'baesong', name: '배송', attributes: [] },
      'subject-areas/sales.yaml': patched(model, 'subject-areas/sales.yaml', {
        entities: [
          'address',
          'customer',
          'order',
          'order_item',
          'product',
          'baesong',
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'entity.update',
      id: 'order',
      set: { definition: '고객이 한 번에 결제하는 주문.' },
    },
    items: (model) => ({
      'entities/order.yaml': patched(model, 'entities/order.yaml', {
        definition: '고객이 한 번에 결제하는 주문.',
      }),
    }),
  },
  {
    start: 'empty',
    before: [{ type: 'entity.create', id: 'a', name: 'A' }],
    command: { type: 'entity.delete', id: 'a' },
    items: () => ({ 'entities/a.yaml': null }),
  },
  {
    start: 'example',
    command: {
      type: 'attribute.create',
      entity: 'order',
      name: '메모',
      id: 'memo',
      dataType: { base: 'string', length: 200 },
      before: 'created_at',
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        attributes: [
          ...attributesOf(model, [
            'ord_no',
            'cust_no',
            'ship_addr_no',
            'bill_addr_no',
            'ord_dtm',
            'total_amt',
          ]),
          { id: 'memo', name: '메모', type: { base: 'string', length: 200 } },
          ...attributesOf(model, ['created_at']),
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'attribute.update',
      entity: 'order',
      id: 'ord_dtm',
      set: { definition: '주문한 시각.' },
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        attributes: orderOf(model).attributes.map((attribute) =>
          attribute.id === 'ord_dtm'
            ? { ...attribute, definition: '주문한 시각.' }
            : attribute,
        ),
      }),
    }),
  },
  {
    start: 'example',
    command: { type: 'attribute.delete', entity: 'order', id: 'total_amt' },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        attributes: attributesOf(model, [
          'ord_no',
          'cust_no',
          'ship_addr_no',
          'bill_addr_no',
          'ord_dtm',
          'created_at',
        ]),
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'attribute.move',
      entity: 'order',
      id: 'total_amt',
      before: 'ord_dtm',
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        attributes: attributesOf(model, [
          'ord_no',
          'cust_no',
          'ship_addr_no',
          'bill_addr_no',
          'total_amt',
          'ord_dtm',
          'created_at',
        ]),
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'key.create',
      entity: 'order',
      kind: 'alternate',
      id: 'ak_ord_dtm',
      attributes: ['ord_dtm'],
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        keys: [
          orderKey(model, 'pk'),
          orderKey(model, 'ie_ord_dtm'),
          { id: 'ak_ord_dtm', kind: 'alternate', attributes: ['ord_dtm'] },
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'key.update',
      entity: 'order',
      id: 'ie_ord_dtm',
      set: { name: '고객별 주문일시' },
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        keys: [
          orderKey(model, 'pk'),
          { ...orderKey(model, 'ie_ord_dtm'), name: '고객별 주문일시' },
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: { type: 'key.delete', entity: 'order', id: 'ie_ord_dtm' },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, { keys: [orderKey(model, 'pk')] }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'key.move',
      entity: 'order',
      id: 'ie_ord_dtm',
      before: 'pk',
    },
    items: (model) => ({
      [ORDER]: patched(model, ORDER, {
        keys: [orderKey(model, 'ie_ord_dtm'), orderKey(model, 'pk')],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'subjectArea.create',
      name: '배송',
      entities: ['order', 'address'],
    },
    items: () => ({
      'subject-areas/baesong.yaml': {
        id: 'baesong',
        name: '배송',
        entities: ['order', 'address'],
      },
    }),
  },
  {
    start: 'example',
    command: { type: 'subjectArea.update', id: 'sales', set: { name: '판매' } },
    items: (model) => ({
      'subject-areas/sales.yaml': patched(model, 'subject-areas/sales.yaml', {
        name: '판매',
      }),
    }),
  },
  {
    start: 'example',
    command: { type: 'subjectArea.delete', id: 'sales' },
    items: () => ({
      'subject-areas/sales.yaml': null,
      'layouts/sales.json': null,
    }),
  },
  {
    start: 'example',
    command: {
      type: 'subjectArea.addEntities',
      id: 'sales',
      entities: ['tag'],
    },
    items: (model) => ({
      'subject-areas/sales.yaml': patched(model, 'subject-areas/sales.yaml', {
        entities: [
          'address',
          'customer',
          'order',
          'order_item',
          'product',
          'tag',
        ],
      }),
    }),
  },
  {
    start: 'example',
    command: {
      type: 'subjectArea.removeEntities',
      id: 'sales',
      entities: ['order'],
    },
    items: (model) => {
      const layout = dataAt(model, 'layouts/sales.json') as LayoutData;
      const { order: _order, ...nodes } = layout.nodes;
      void _order;
      return {
        'subject-areas/sales.yaml': patched(model, 'subject-areas/sales.yaml', {
          entities: ['address', 'customer', 'order_item', 'product'],
        }),
        'layouts/sales.json': { ...layout, nodes },
      };
    },
  },
  {
    start: 'empty',
    command: {
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'a', name: 'A' },
        {
          type: 'attribute.create',
          entity: 'a',
          id: 'a_no',
          name: 'A 번호',
          dataType: { base: 'integer' },
          nullable: false,
        },
        {
          type: 'key.create',
          entity: 'a',
          kind: 'primary',
          attributes: ['a_no'],
        },
      ],
    },
    items: () => ({
      'entities/a.yaml': {
        id: 'a',
        name: 'A',
        attributes: [
          {
            id: 'a_no',
            name: 'A 번호',
            type: { base: 'integer' },
            nullable: false,
          },
        ],
        keys: [{ id: 'pk', kind: 'primary', attributes: ['a_no'] }],
      },
    }),
  },
  {
    start: 'example',
    command: {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'tag',
      child: 'category',
    },
    items: (model) => {
      const category = dataAt(model, 'entities/category.yaml') as EntityData;
      return {
        'relationships/tag_category.yaml': {
          id: 'tag_category',
          kind: 'non-identifying',
          parent: 'tag',
          child: 'category',
        },
        'entities/category.yaml': patched(model, 'entities/category.yaml', {
          attributes: [
            ...category.attributes,
            {
              id: 'tag_no',
              name: '태그번호',
              domain: 'number',
              nullable: false,
              physical: { name: 'TAG_NO' },
              migratedFrom: [
                { relationship: 'tag_category', attribute: 'tag_no' },
              ],
            },
          ],
        }),
      };
    },
  },
  {
    start: 'example',
    command: {
      type: 'relationship.update',
      id: 'customer_places_order',
      set: { cardinality: { parent: 'zero-or-one' } },
    },
    items: (model) => ({
      'relationships/customer_places_order.yaml': patched(
        model,
        'relationships/customer_places_order.yaml',
        { cardinality: { parent: 'zero-or-one' } },
      ),
      [ORDER]: patched(model, ORDER, {
        attributes: orderOf(model).attributes.map((attribute) => {
          if (attribute.id !== 'cust_no') return attribute;
          const { nullable: _nullable, ...rest } = attribute;
          void _nullable;
          return rest;
        }),
      }),
    }),
  },
  {
    start: 'example',
    command: { type: 'relationship.delete', id: 'order_ships_to' },
    items: (model) => ({
      'relationships/order_ships_to.yaml': null,
      [ORDER]: patched(model, ORDER, {
        attributes: attributesOf(model, [
          'ord_no',
          'cust_no',
          'bill_addr_no',
          'ord_dtm',
          'total_amt',
          'created_at',
        ]),
      }),
    }),
  },
  ...SUBTYPE_SAMPLES,
  ...DICTIONARY_SAMPLES,
  ...LAYOUT_SAMPLES,
];

/**
 * The re-check's case 1 of FR-04 (AC-07), for entity `x` with attributes
 * `[a, b]`: repairs `a.ext`, moves `b` before `a` and gives `b` an unsafe
 * integer, so the new unwritable value sits where the old one was.
 */
export const MOVE_ONTO_OLD_PLACE = {
  type: 'batch',
  commands: [
    { type: 'attribute.update', entity: 'x', id: 'a', unset: ['ext'] },
    { type: 'attribute.move', entity: 'x', id: 'b', before: 'a' },
    {
      type: 'attribute.update',
      entity: 'x',
      id: 'b',
      set: { ext: { wide: 2 ** 53 } },
    },
  ],
} as const;
