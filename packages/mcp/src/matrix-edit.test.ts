import { afterEach, describe, expect, test, vi } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, readAll } from '../testing/files.js';
import {
  brokenChangeset,
  brokenManifestA,
  COLLISION_ID,
  duplicateEntities,
  duplicateSubjectAreas,
  emptyFs,
  hugeText,
  idCollision,
  listDenied,
  malformedList,
  over,
  twoCopies,
  withPending,
} from '../testing/fixtures.js';
import { forbiddenFs, type CountingFs } from '../testing/fs.js';

type Json = Record<string, unknown>;

/** The edit tools and apply_changeset with their required fields (appendix A.2, A.3). */
const TOOLS: readonly [string, Json][] = [
  ['create_entity', { name: '배송' }],
  ['add_attribute', { entity: 'order', name: '메모' }],
  [
    'create_relationship',
    { kind: 'non-identifying', parent: 'order', child: 'tag' },
  ],
  ['rename', { kind: 'entity', id: 'tag', name: '태그2' }],
  ['update_entity', { id: 'tag', set: { definition: 'x' } }],
  [
    'update_attribute',
    { entity: 'tag', id: 'tag_nm', set: { nullable: true } },
  ],
  ['update_relationship', { id: 'product_has_tag', set: { name: '태깅' } }],
  ['create_key', { entity: 'tag', kind: 'alternate', attributes: ['tag_nm'] }],
  [
    'update_key',
    { entity: 'tag', id: 'pk', set: { physical: { name: 'PK_T' } } },
  ],
  ['create_subject_area', { name: '배송', entities: ['order'] }],
  ['update_subject_area', { id: 'sales', addEntities: ['tag'] }],
  [
    'create_subtype',
    { supertype: 'product', members: [{ entity: 'address' }] },
  ],
  [
    'update_subtype',
    { id: 'customer_type', set: { exclusivity: 'inclusive' } },
  ],
  ['create_word', { name: '배송', abbreviation: 'DLVR' }],
  ['update_word', { id: 'cust', set: { definition: 'x' } }],
  ['create_term', { name: '주문명', words: ['ord', 'nm'] }],
  ['update_term', { id: 'cust_no', set: { definition: 'x' } }],
  ['create_domain', { name: '여부', dataType: { base: 'boolean' } }],
  ['update_domain', { id: 'code', set: { definition: 'x' } }],
  ['delete_object', { kind: 'entity', id: 'tag' }],
  ['apply_changeset', {}],
];

interface Row {
  code: string;
  fs: () => CountingFs | Promise<CountingFs>;
  args: Json;
  error: Json;
}

const INTERNAL = 'entry.name.endsWith is not a function';

/** Plan chapter 1, "공통 행". */
const COMMON: readonly Row[] = [
  {
    code: 'invalid-input',
    fs: () => forbiddenFs(memoryFs(exampleCopy())),
    args: { bogus: 1 },
    error: {
      code: 'invalid-input',
      message: '/ must NOT have additional properties: "bogus"',
    },
  },
  {
    code: 'no-model',
    fs: emptyFs,
    args: {},
    error: { code: 'no-model', message: 'No model found in the opened folder' },
  },
  {
    code: 'model-required',
    fs: twoCopies,
    args: {},
    error: {
      code: 'model-required',
      message: 'Several models (2): a, b; pass "model"',
      models: ['a', 'b'],
    },
  },
  {
    code: 'model-not-found',
    fs: twoCopies,
    args: { model: 'c' },
    error: {
      code: 'model-not-found',
      message: 'No model at "c". Models: a, b',
      models: ['a', 'b'],
    },
  },
  {
    code: 'model-unreadable',
    fs: brokenManifestA,
    args: { model: 'a' },
    error: {
      code: 'model-unreadable',
      message:
        "Cannot read the model at a: / must have required property 'formatVersion'",
      issues: [
        {
          rule: 'schema',
          severity: 'error',
          file: 'a/model.yaml',
          path: '',
          line: 1,
          column: 1,
          message: "/ must have required property 'formatVersion'",
        },
        {
          rule: 'schema',
          severity: 'error',
          file: 'a/model.yaml',
          path: '/name',
          line: 2,
          column: 1,
          message: '/name must be string',
        },
      ],
      issueTotal: 2,
    },
  },
  {
    code: 'changeset-not-found',
    fs: withPending,
    args: { changeset: 'nope' },
    error: {
      code: 'changeset-not-found',
      message: 'No changeset "nope" for model ".". Pending: a1, b1',
      changesets: ['a1', 'b1'],
    },
  },
  {
    code: 'changeset-invalid',
    fs: brokenChangeset,
    args: { changeset: 'bad' },
    error: { code: 'changeset-invalid', message: 'Changeset bad is not JSON' },
  },
  {
    code: 'changeset-stale',
    fs: idCollision,
    args: { changeset: COLLISION_ID },
    error: {
      code: 'changeset-stale',
      message: `Changeset ${COLLISION_ID} no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"`,
      changeset: COLLISION_ID,
      stale: true,
      generated: {
        entity: 'delivery',
        attribute: 'ord_no',
        relationship: 'order_delivery',
        parentAttribute: 'ord_no',
      },
    },
  },
  {
    code: 'io',
    fs: listDenied,
    args: {},
    error: { code: 'io', message: "EACCES: permission denied, scandir ''" },
  },
  {
    code: 'internal',
    fs: malformedList,
    args: {},
    error: { code: 'internal', message: INTERNAL },
  },
];

const CASES = TOOLS.flatMap(([tool, required]) =>
  COMMON.map((row) => [tool, row.code, required, row] as const),
);

const HUGE = hugeText(1_000_001);
const TOO_LONG = {
  code: 'invalid-command',
  message: 'command has more than 1000000 characters of text',
};
const ORDERS_TAKEN =
  'table name "ORDERS" is already used by "order" in the same schema';
const NO_DOMAIN = 'attribute "memo": unknown domain "nodomain"';

/** A refusal of the first command of the batch, with that command. */
const first = (code: string, what: string, command: Json): Json => ({
  code,
  message: `commands[0]: ${what}`,
  index: 0,
  command,
});

const VALIDATION: Record<string, [Json, Json]> = {
  create_entity: [
    { name: '주문2', physical: { name: 'ORDERS' } },
    {
      code: 'validation',
      message: `The command would break the model: entities/orders.yaml: ${ORDERS_TAKEN}`,
      issues: [
        {
          rule: 'R11',
          severity: 'error',
          file: 'entities/orders.yaml',
          path: '/physical/name',
          message: ORDERS_TAKEN,
        },
      ],
      issueTotal: 1,
    },
  ],
  add_attribute: [
    { entity: 'order', name: '메모', domain: 'nodomain' },
    {
      code: 'validation',
      message: `The command would break the model: entities/order.yaml: ${NO_DOMAIN}`,
      issues: [
        {
          rule: 'R02',
          severity: 'error',
          file: 'entities/order.yaml',
          path: '/attributes/7/domain',
          message: NO_DOMAIN,
        },
      ],
      issueTotal: 1,
    },
  ],
  create_relationship: [
    { kind: 'non-identifying', parent: 'order', child: 'order' },
    {
      code: 'validation',
      message:
        'The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one',
      issues: [
        {
          rule: 'R04',
          severity: 'error',
          file: 'relationships/order_order.yaml',
          path: '',
          message:
            '"order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0)',
        },
      ],
      issueTotal: 1,
      rolenameNeeds: [
        { attribute: 'ord_no', needed: true, reason: 'self-reference' },
      ],
    },
  ],
  rename: [
    { kind: 'entity', id: 'tag', physicalName: 'ORDERS' },
    {
      code: 'validation',
      message: `The command would break the model: entities/tag.yaml: ${ORDERS_TAKEN}`,
      issues: [
        {
          rule: 'R11',
          severity: 'error',
          file: 'entities/tag.yaml',
          path: '/physical/name',
          message: ORDERS_TAKEN,
        },
      ],
      issueTotal: 1,
    },
  ],
};

const example = () => over(exampleCopy());

/** Plan chapter 1, "도구 자신의 행" of `matrix-edit`. */
const OWN: readonly [string, string, () => CountingFs, Json, Json][] = [
  [
    'create_entity',
    'invalid-command',
    example,
    { name: '배송', note: HUGE },
    TOO_LONG,
  ],
  [
    'create_entity',
    'not-found',
    example,
    { name: '배송', subjectArea: 'x' },
    first('not-found', 'subject area "x" does not exist', {
      type: 'entity.create',
      name: '배송',
      subjectArea: 'x',
    }),
  ],
  [
    'create_entity',
    'ambiguous-target',
    duplicateSubjectAreas,
    { name: '배송', subjectArea: 'sa_dup' },
    first(
      'ambiguous-target',
      'subject area "sa_dup" is not unique in the model',
      {
        type: 'entity.create',
        name: '배송',
        subjectArea: 'sa_dup',
      },
    ),
  ],
  [
    'create_entity',
    'id-taken',
    example,
    { name: '배송', id: 'order' },
    first('id-taken', 'entity id "order" is already used', {
      type: 'entity.create',
      name: '배송',
      id: 'order',
    }),
  ],
  ['create_entity', 'validation', example, ...VALIDATION.create_entity!],
  [
    'add_attribute',
    'invalid-command',
    example,
    { entity: 'order', name: '메모', note: HUGE },
    TOO_LONG,
  ],
  [
    'add_attribute',
    'not-found',
    example,
    { entity: 'nope', name: '메모' },
    first('not-found', 'entity "nope" does not exist', {
      type: 'attribute.create',
      entity: 'nope',
      name: '메모',
    }),
  ],
  [
    'add_attribute',
    'ambiguous-target',
    duplicateEntities,
    { entity: 'dup', name: '메모' },
    first('ambiguous-target', 'entity "dup" is not unique in the model', {
      type: 'attribute.create',
      entity: 'dup',
      name: '메모',
    }),
  ],
  [
    'add_attribute',
    'id-taken',
    example,
    { entity: 'order', name: '메모', id: 'ord_no' },
    first(
      'id-taken',
      'attribute id "ord_no" is already used in entity "order"',
      {
        type: 'attribute.create',
        entity: 'order',
        name: '메모',
        id: 'ord_no',
      },
    ),
  ],
  ['add_attribute', 'validation', example, ...VALIDATION.add_attribute!],
  [
    'create_relationship',
    'invalid-command',
    example,
    {
      kind: 'non-identifying',
      parent: 'order',
      child: 'tag',
      definition: HUGE,
    },
    TOO_LONG,
  ],
  [
    'create_relationship',
    'not-found',
    example,
    { kind: 'non-identifying', parent: 'nope', child: 'tag' },
    first('not-found', 'entity "nope" does not exist', {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'nope',
      child: 'tag',
    }),
  ],
  [
    'create_relationship',
    'ambiguous-target',
    duplicateEntities,
    { kind: 'non-identifying', parent: 'order', child: 'dup' },
    first('ambiguous-target', 'entity "dup" is not unique in the model', {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'order',
      child: 'dup',
    }),
  ],
  [
    'create_relationship',
    'id-taken',
    example,
    {
      kind: 'non-identifying',
      parent: 'order',
      child: 'tag',
      id: 'customer_places_order',
    },
    first(
      'id-taken',
      'relationship id "customer_places_order" is already used',
      {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'order',
        child: 'tag',
        id: 'customer_places_order',
      },
    ),
  ],
  [
    'create_relationship',
    'validation',
    example,
    ...VALIDATION.create_relationship!,
  ],
  [
    'rename',
    'invalid-command',
    example,
    { kind: 'entity', id: 'tag', name: '' },
    first(
      'invalid-command',
      '/set/name must NOT have fewer than 1 characters',
      {
        type: 'entity.update',
        id: 'tag',
        set: { name: '' },
      },
    ),
  ],
  [
    'rename',
    'not-found',
    example,
    { kind: 'entity', id: 'nope', name: 'x' },
    first('not-found', 'entity "nope" does not exist', {
      type: 'entity.update',
      id: 'nope',
      set: { name: 'x' },
    }),
  ],
  [
    'rename',
    'ambiguous-target',
    duplicateEntities,
    { kind: 'entity', id: 'dup', name: 'x' },
    first('ambiguous-target', 'entity "dup" is not unique in the model', {
      type: 'entity.update',
      id: 'dup',
      set: { name: 'x' },
    }),
  ],
  ['rename', 'validation', example, ...VALIDATION.rename!],
];

describe('C.1 오류 행렬: 편집', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
    vi.restoreAllMocks();
  });

  test.each(CASES)(
    '%s %s auto-apply off',
    async (tool, code, required, row) => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fs = await row.fs();
      const c = await serve(fs);
      open.push(c);
      const result = await c.call(tool, { ...required, ...row.args });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({ error: row.error });
      expect(result.texts[0]!.split('\n')[0]).toBe(
        `${code}: ${row.error.message as string}`,
      );
      expect(fs.counts.writeText).toBe(0);
      expect(fs.counts.remove).toBe(0);
      if (code === 'invalid-input') expect(fs.total()).toBe(0);
      if (code === 'internal') {
        expect(logged.mock.calls).toEqual([
          [`Unexpected error in ${tool}: ${INTERNAL}`],
        ]);
      } else {
        expect(logged).not.toHaveBeenCalled();
      }
    },
  );

  test.each(OWN)(
    '%s %s auto-apply off',
    async (tool, code, fs, args, error) => {
      const counted = fs();
      const c = await serve(counted);
      open.push(c);
      const result = await c.call(tool, args);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({ error });
      expect(result.texts[0]!.split('\n')[0]).toBe(
        `${code}: ${error.message as string}`,
      );
      expect(counted.counts.writeText).toBe(0);
      expect(counted.counts.remove).toBe(0);
    },
  );

  test.each(Object.entries(VALIDATION))(
    '%s validation auto-apply on',
    async (tool, [args, error]) => {
      const fs = example();
      const c = await serve(fs, { autoApply: true });
      open.push(c);
      const result = await c.call(tool, args);
      expect(result.structuredContent).toEqual({ error });
      expect(fs.counts.writeText).toBe(0);
      expect(fs.counts.remove).toBe(0);
      expect(
        Object.keys(await readAll(fs)).some((path) =>
          path.startsWith('.erdmaker/'),
        ),
      ).toBe(false);
    },
  );
});
