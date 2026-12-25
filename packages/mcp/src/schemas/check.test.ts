import { createEditor, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { exampleCopy, memoryFs } from '../../testing/files.js';
import { checkInput } from './check.js';
import { TOOL_NAMES, type ToolName } from './tools.js';

/** A text of 1,000,001 code units: over the core's text limit, which the schema does not see. */
const HUGE = 'x'.repeat(1_000_001);

/** The core's message for `command` run as the one command of a batch on the example. */
async function coreMessage(command: Record<string, unknown>): Promise<string> {
  const { model } = await loadModel(memoryFs(exampleCopy()), '');
  const result = createEditor(model).execute({
    type: 'batch',
    commands: [command],
  });
  if (result.ok) throw new Error('test: the core took the command');
  expect(result.code).toBe('invalid-command');
  expect(result.message.startsWith('commands[0]: ')).toBe(true);
  return result.message.slice('commands[0]: '.length);
}

/** One input of each tool that fits its schema. */
const VALID: Readonly<Record<ToolName, Record<string, unknown>>> = {
  list_entities: { subjectArea: 'sa_main', limit: 500, cursor: '100' },
  get_entity: { entity: 'order', model: '.', changeset: 'c1' },
  search_model: { query: 'x', kinds: ['entity', 'word'], limit: 200 },
  get_subject_area: {},
  lookup_term: { name: '', term: 'ord_no' },
  create_entity: {
    name: '배송',
    attributes: [{ name: '배송번호', primaryKey: true }],
    newChangeset: true,
    title: 't',
    description: 'd',
  },
  add_attribute: { entity: 'order', name: '메모', primaryKey: false },
  create_relationship: {
    kind: 'non-identifying',
    parent: 'order',
    child: 'tag',
  },
  rename: { kind: 'entity', id: 'tag', name: '' },
  update_entity: { id: 'tag', set: { definition: 'x' } },
  update_attribute: { entity: 'tag', id: 'tag_nm', set: { nullable: true } },
  update_relationship: { id: 'product_has_tag', set: { name: '태깅' } },
  create_key: { entity: 'tag', kind: 'alternate', attributes: ['tag_nm'] },
  update_key: { entity: 'tag', id: 'pk', set: { physical: { name: 'PK_T' } } },
  create_subject_area: { name: '배송', entities: ['order'] },
  update_subject_area: { id: 'sales', addEntities: ['tag'] },
  create_subtype: { supertype: 'product', members: [{ entity: 'address' }] },
  update_subtype: { id: 'customer_type', set: { exclusivity: 'inclusive' } },
  create_word: { name: '배송', abbreviation: 'DLVR' },
  update_word: { id: 'cust', set: { definition: 'x' } },
  create_term: { name: '주문명', words: ['ord', 'nm'] },
  update_term: { id: 'cust_no', set: { definition: 'x' } },
  create_domain: { name: '여부', dataType: { base: 'boolean' } },
  update_domain: { id: 'code', set: { definition: 'x' } },
  delete_object: { kind: 'entity', id: 'tag' },
  apply_changeset: { changeset: 'c1' },
  validate_model: { limit: 1 },
  check_naming: { kinds: ['term'] },
  generate_ddl: { dialect: 'mysql', startLine: 1, maxLines: 2000 },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('입력 검사 (FR-11, 부록 C.3)', () => {
  test('create_entity {}: the required name', () => {
    expect(checkInput('create_entity', {})).toBe(
      "/ must have required property 'name'",
    );
  });

  test('create_entity { name: 3, bogus: 1 }: the first message in code unit order', () => {
    expect(checkInput('create_entity', { name: 3, bogus: 1 })).toBe(
      '/ must NOT have additional properties: "bogus"',
    );
  });

  test('generate_ddl { dialect: oracle }', () => {
    expect(checkInput('generate_ddl', { dialect: 'oracle' })).toBe(
      '/dialect must be equal to one of the allowed values',
    );
  });

  test('of two errors the first in code unit order, not the order Ajv found them', () => {
    expect(checkInput('list_entities', { subjectArea: 'Bad', limit: 0 })).toBe(
      '/limit must be >= 1',
    );
    expect(checkInput('get_entity', { model: '', entity: 'Bad' })).toBe(
      '/entity must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"',
    );
  });

  test.each(TOOL_NAMES)('%s: a fitting input passes', (tool) => {
    expect(checkInput(tool, VALID[tool])).toBeUndefined();
  });

  test.each(TOOL_NAMES)('%s: an unknown key does not pass', (tool) => {
    expect(checkInput(tool, { ...VALID[tool], bogus: 1 })).toBe(
      '/ must NOT have additional properties: "bogus"',
    );
  });

  test('many-to-many with cardinality.parent: as the core says it', async () => {
    const input = {
      kind: 'many-to-many',
      parent: 'order',
      child: 'tag',
      cardinality: { parent: 'one' },
    };
    const message = checkInput('create_relationship', input);
    expect(message).toBeDefined();
    expect(message).toBe(
      await coreMessage({ type: 'relationship.create', ...input }),
    );
  });

  test("child 'exactly' without count: as the core says it", async () => {
    const input = {
      kind: 'non-identifying',
      parent: 'order',
      child: 'tag',
      cardinality: { child: 'exactly' },
    };
    const message = checkInput('create_relationship', input);
    expect(message).toBeDefined();
    expect(message).toBe(
      await coreMessage({ type: 'relationship.create', ...input }),
    );
  });

  test('default: [1]: as the core says it', async () => {
    const input = { entity: 'order', name: 'x', default: [1] };
    const message = checkInput('add_attribute', input);
    expect(message).toBeDefined();
    expect(message).toBe(
      await coreMessage({ type: 'attribute.create', ...input }),
    );
  });

  test('domain and dataType together: as the core says it', async () => {
    const input = {
      entity: 'order',
      name: 'x',
      domain: 'd',
      dataType: { base: 'string' },
    };
    const message = checkInput('add_attribute', input);
    expect(message).toBeDefined();
    expect(message).toBe(
      await coreMessage({ type: 'attribute.create', ...input }),
    );
  });

  test('repeated kinds of search_model', () => {
    expect(
      checkInput('search_model', { query: 'x', kinds: ['entity', 'entity'] }),
    ).toBe(
      '/kinds must NOT have duplicate items (items ## 1 and 0 are identical)',
    );
  });

  test('repeated kinds of check_naming', () => {
    expect(checkInput('check_naming', { kinds: ['term', 'term'] })).toBe(
      '/kinds must NOT have duplicate items (items ## 1 and 0 are identical)',
    );
  });

  test('no kinds at all is not "every kind"', () => {
    expect(checkInput('search_model', { query: 'x', kinds: [] })).toBe(
      '/kinds must NOT have fewer than 1 items',
    );
  });

  test('the schema does not count text against the core limit (the hugeText inputs pass)', () => {
    expect(checkInput('create_entity', { name: '배송', note: HUGE })).toBe(
      undefined,
    );
    expect(
      checkInput('add_attribute', {
        entity: 'order',
        name: '메모',
        note: HUGE,
      }),
    ).toBe(undefined);
    expect(
      checkInput('create_relationship', {
        kind: 'non-identifying',
        parent: 'order',
        child: 'tag',
        definition: HUGE,
      }),
    ).toBe(undefined);
  });

  test('any text is a cursor to the schema', () => {
    for (const tool of [
      'list_entities',
      'search_model',
      'get_subject_area',
      'validate_model',
      'check_naming',
    ] as const) {
      expect(
        checkInput(tool, { ...VALID[tool], cursor: 'not a number' }),
      ).toBeUndefined();
    }
    expect(checkInput('list_entities', { cursor: 3 })).toBe(
      '/cursor must be string',
    );
  });

  test('the limits of appendix A', () => {
    expect(checkInput('list_entities', { limit: 501 })).toBe(
      '/limit must be <= 500',
    );
    expect(checkInput('search_model', { query: 'x', limit: 201 })).toBe(
      '/limit must be <= 200',
    );
    expect(checkInput('validate_model', { limit: 1.5 })).toBe(
      '/limit must be integer',
    );
    expect(checkInput('search_model', { query: '' })).toBe(
      '/query must NOT have fewer than 1 characters',
    );
    expect(checkInput('search_model', { query: 'x'.repeat(201) })).toBe(
      '/query must NOT have more than 200 characters',
    );
    expect(checkInput('lookup_term', { name: 'x'.repeat(1001) })).toBe(
      '/name must NOT have more than 1000 characters',
    );
    expect(checkInput('lookup_term', { name: 'x'.repeat(1000) })).toBe(
      undefined,
    );
    expect(checkInput('get_entity', { entity: 'order', model: '' })).toBe(
      '/model must NOT have fewer than 1 characters',
    );
    expect(
      checkInput('get_entity', { entity: 'order', model: 'm'.repeat(4097) }),
    ).toBe('/model must NOT have more than 4096 characters');
    expect(checkInput('rename', { kind: 'entity', id: 'tag', title: '' })).toBe(
      '/title must NOT have fewer than 1 characters',
    );
    expect(
      checkInput('rename', {
        kind: 'entity',
        id: 'tag',
        name: 'x',
        description: 'd'.repeat(2001),
      }),
    ).toBe('/description must NOT have more than 2000 characters');
    expect(
      checkInput('generate_ddl', { dialect: 'mysql', maxLines: 2001 }),
    ).toBe('/maxLines must be <= 2000');
    expect(checkInput('generate_ddl', { dialect: 'mysql', startLine: 0 })).toBe(
      '/startLine must be >= 1',
    );
  });

  test('a changeset id has the pattern of the format ids', () => {
    expect(checkInput('apply_changeset', { changeset: 'Fix' })).toBe(
      '/changeset must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"',
    );
    expect(checkInput('apply_changeset', { changeset: 'a'.repeat(64) })).toBe(
      '/changeset must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"',
    );
    expect(
      checkInput('apply_changeset', { changeset: '20261201t093012z-3f9a1c' }),
    ).toBeUndefined();
  });

  test('rename takes an empty name in the schema (appendix A.2: the core refuses it)', () => {
    expect(checkInput('rename', { kind: 'entity', id: 'tag', name: '' })).toBe(
      undefined,
    );
    expect(
      checkInput('rename', { kind: 'entity', id: 'tag', physicalName: '' }),
    ).toBe('/physicalName must NOT have fewer than 1 characters');
    expect(checkInput('rename', { kind: 'table', id: 'tag', name: 'x' })).toBe(
      '/kind must be equal to one of the allowed values',
    );
  });

  test('nothing is written to the console while the checker is made and used', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (name) => vi.spyOn(console, name).mockImplementation(() => {}),
    );
    vi.resetModules();
    const fresh = (await import('./check.js')) as typeof import('./check.js');
    for (const tool of TOOL_NAMES) {
      fresh.checkInput(tool, VALID[tool]);
      fresh.checkInput(tool, { ...VALID[tool], bogus: 1 });
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  test('create_entity { bogus: 1 }: the first in code unit order, not in locale order', () => {
    // Code units put "NOT" (N) before "have" (h); a locale order would not.
    expect(checkInput('create_entity', { bogus: 1 })).toBe(
      '/ must NOT have additional properties: "bogus"',
    );
    expect(
      [
        "/ must have required property 'name'",
        '/ must NOT have additional properties: "bogus"',
      ].sort((a, b) => a.localeCompare(b))[0],
    ).toBe("/ must have required property 'name'");
  });

  test('two very deep arrays as kinds: an invalid-input message, no throw', () => {
    const deep = (n: number): unknown =>
      JSON.parse('['.repeat(n) + ']'.repeat(n));
    const kinds = [deep(10000), deep(10000)];
    expect(checkInput('search_model', { query: 'x', kinds })).toBe(
      '/kinds/0 must be equal to one of the allowed values',
    );
    expect(checkInput('check_naming', { kinds })).toBe(
      '/kinds/0 must be equal to one of the allowed values',
    );
  });

  test('a large kinds list of distinct texts is read in linear time, not pair by pair', () => {
    // Counts the reads of the items: comparing every pair reads them n²/2 times.
    const n = 2000;
    for (const tool of ['search_model', 'check_naming'] as const) {
      let reads = 0;
      const items = Array.from({ length: n }, (_, i) => `k${i}`);
      const kinds = new Proxy(items, {
        get(target, key, receiver) {
          if (typeof key === 'string' && /^[0-9]+$/.test(key)) reads += 1;
          return Reflect.get(target, key, receiver) as unknown;
        },
      });
      const input = tool === 'search_model' ? { query: 'x', kinds } : { kinds };
      expect(checkInput(tool, input)).toBe(
        '/kinds/0 must be equal to one of the allowed values',
      );
      expect(reads).toBeLessThanOrEqual(10 * n);
    }
  });
});
