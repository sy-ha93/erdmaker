import { FileNotFoundError, type FileSystemAdapter } from '@erdmaker/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { connect, FIXED, serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs } from '../testing/files.js';
import { malformedListFs } from '../testing/fs.js';
import { guardAdapter } from './changeset/store.js';
import { createServer } from './index.js';
import { createQueue } from './queue.js';
import { toolInputSchemas } from './schemas/tools.js';

/** Appendix A's tools, in its order. */
const NAMES = [
  'list_entities',
  'get_entity',
  'search_model',
  'get_subject_area',
  'lookup_term',
  'create_entity',
  'add_attribute',
  'create_relationship',
  'rename',
  'update_entity',
  'update_attribute',
  'update_relationship',
  'create_key',
  'update_key',
  'create_subject_area',
  'update_subject_area',
  'create_subtype',
  'update_subtype',
  'create_word',
  'update_word',
  'create_term',
  'update_term',
  'create_domain',
  'update_domain',
  'delete_object',
  'apply_changeset',
  'validate_model',
  'check_naming',
  'generate_ddl',
];

const READ_ONLY = { readOnlyHint: true, idempotentHint: true };
const EDIT = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
};
const APPLY = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
};

/** Appendix A.0's annotations, edit tools as registered with auto-apply off. */
const ANNOTATIONS: Record<string, object> = {
  list_entities: READ_ONLY,
  get_entity: READ_ONLY,
  search_model: READ_ONLY,
  get_subject_area: READ_ONLY,
  lookup_term: READ_ONLY,
  create_entity: EDIT,
  add_attribute: EDIT,
  create_relationship: EDIT,
  rename: EDIT,
  update_entity: EDIT,
  update_attribute: EDIT,
  update_relationship: EDIT,
  create_key: EDIT,
  update_key: EDIT,
  create_subject_area: EDIT,
  update_subject_area: EDIT,
  create_subtype: EDIT,
  update_subtype: EDIT,
  create_word: EDIT,
  update_word: EDIT,
  create_term: EDIT,
  update_term: EDIT,
  create_domain: EDIT,
  update_domain: EDIT,
  delete_object: EDIT,
  apply_changeset: APPLY,
  validate_model: READ_ONLY,
  check_naming: READ_ONLY,
  generate_ddl: READ_ONLY,
};

/** Appendix E.3, one paragraph. */
const INSTRUCTIONS_OFF = [
  'erdmaker serves the data models (logical and physical) stored as files in one folder.',
  'Read with list_entities, get_entity, search_model, get_subject_area and lookup_term.',
  'Edit with the create_, add_ and update_ tools, rename and delete_object: these do not change',
  'the model files. They append core commands to a pending changeset under',
  '<model>/.erdmaker/changesets/ and return its id. Later edits in this session go to the same',
  'changeset and see the earlier ones. Call apply_changeset to write the changeset to the model',
  'files, then validate_model. Pass "changeset" to a read tool to see the model with a pending',
  'changeset applied. Ids never change: rename changes names only. When the folder holds several',
  'models, pass "model" (a folder path the error lists). Errors carry a code and, for rule',
  'violations, the rule id (R01–R12, P01, P02) of docs/format-v0.md.',
].join(' ');

/** Appendix E.3 with auto-apply on: the span about changesets gives way to its line. */
const INSTRUCTIONS_ON = [
  'erdmaker serves the data models (logical and physical) stored as files in one folder.',
  'Read with list_entities, get_entity, search_model, get_subject_area and lookup_term.',
  'Edit with the create_, add_ and update_ tools, rename and delete_object: these write the model',
  'files at once (auto-apply is on). Call validate_model after editing.',
  'Pass "changeset" to a read tool to see the model with a pending',
  'changeset applied. Ids never change: rename changes names only. When the folder holds several',
  'models, pass "model" (a folder path the error lists). Errors carry a code and, for rule',
  'violations, the rule id (R01–R12, P01, P02) of docs/format-v0.md.',
].join(' ');

describe('서버', () => {
  let open: Connected[] = [];
  const keep = <T extends Connected>(c: T): T => {
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('tools/list gives the tools of appendix A in its order', async () => {
    const c = keep(await serve(exampleCopy()));
    const { tools } = await c.client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(NAMES);
  });

  test('every tool carries the annotations of appendix A.0', async () => {
    const c = keep(await serve(exampleCopy()));
    const { tools } = await c.client.listTools();
    expect(
      Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations])),
    ).toEqual(ANNOTATIONS);
  });

  test('with auto-apply on the edit tools are destructive', async () => {
    const c = keep(await serve(exampleCopy(), { autoApply: true }));
    const { tools } = await c.client.listTools();
    const on = { ...EDIT, destructiveHint: true };
    expect(
      Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations])),
    ).toEqual(
      Object.fromEntries(
        Object.entries(ANNOTATIONS).map(([name, value]) => [
          name,
          value === EDIT ? on : value,
        ]),
      ),
    );
  });

  test('the input schemas are the expanded ones, with no $ref or $defs', async () => {
    const c = keep(await serve(exampleCopy()));
    const { tools } = await c.client.listTools();
    const schemas = toolInputSchemas();
    for (const tool of tools) {
      expect(tool.inputSchema).toEqual(
        schemas[tool.name as keyof typeof schemas],
      );
      const text = JSON.stringify(tool.inputSchema);
      expect(text).not.toContain('"$ref"');
      expect(text).not.toContain('"$defs"');
    }
  });

  test('every tool has an English description of its own', async () => {
    const c = keep(await serve(exampleCopy()));
    const { tools } = await c.client.listTools();
    const texts = tools.map((tool) => tool.description ?? '');
    expect(new Set(texts).size).toBe(29);
    for (const text of texts) expect(text).toMatch(/^[\x20-\x7e]{40,}$/);
  });

  test('the server info is erdmaker 0.0.0', async () => {
    const c = keep(await serve(exampleCopy()));
    expect(c.client.getServerVersion()).toEqual({
      name: 'erdmaker',
      version: '0.0.0',
    });
  });

  test('the only capability is tools, with listChanged: false', async () => {
    const c = keep(await serve(exampleCopy()));
    expect(c.client.getServerCapabilities()).toEqual({
      tools: { listChanged: false },
    });
  });

  test('the instructions are appendix E.3, auto-apply off', async () => {
    const c = keep(await serve(exampleCopy()));
    expect(c.client.getInstructions()).toBe(INSTRUCTIONS_OFF);
  });

  test('the instructions with auto-apply on say the files are written at once', async () => {
    const c = keep(await serve(exampleCopy(), { autoApply: true }));
    expect(c.client.getInstructions()).toBe(INSTRUCTIONS_ON);
  });

  test('an unknown tool is the protocol error -32602', async () => {
    const c = keep(await serve(exampleCopy()));
    await expect(c.call('nope', {})).rejects.toMatchObject({ code: -32602 });
  });

  test('a call without arguments is a call with {}', async () => {
    const c = keep(await serve(exampleCopy()));
    const result = await c.call('list_entities');
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toMatchObject({ total: 10 });
  });

  test('newMcpServer gives a new McpServer each time', () => {
    const server = createServer({ ...FIXED, fs: memoryFs(exampleCopy()) });
    expect(server.newMcpServer()).not.toBe(server.newMcpServer());
  });

  test('two calls sent together run one after the other', async () => {
    const inner = memoryFs(exampleCopy());
    const log: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let reached: () => void = () => undefined;
    const reachedGate = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let first = true;
    const fs: FileSystemAdapter = {
      async list(dir) {
        log.push(`list ${dir}`);
        if (first) {
          first = false;
          reached();
          await held;
        }
        return inner.list(dir);
      },
      async readText(path) {
        log.push(`readText ${path}`);
        return inner.readText(path);
      },
      writeText: (path, text) => inner.writeText(path, text),
      remove: (path) => inner.remove(path),
    };
    const c = keep(
      await connect(createServer({ ...FIXED, fs }).newMcpServer()),
    );
    const one = c.call('list_entities', {});
    await reachedGate;
    const two = c.call('get_entity', { entity: 'tag' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(log).toEqual(['list ']);
    release();
    const [a, b] = await Promise.all([one, two]);
    expect(a.isError).toBe(false);
    expect(b.isError).toBe(false);
    const firstOfTwo = log.lastIndexOf('list ');
    expect(firstOfTwo).toBeGreaterThan(0);
    expect(log.slice(0, firstOfTwo)).toContain('readText model.yaml');
  });

  test('a refusal of the adapter is io, whatever its class', async () => {
    const inner = memoryFs(exampleCopy());
    const c = keep(
      await serve({
        ...inner,
        list: (dir) =>
          dir === ''
            ? Promise.reject(new TypeError('denied by the adapter'))
            : inner.list(dir),
      }),
    );
    const result = await c.call('list_entities', {});
    expect(result.structuredContent).toEqual({
      error: { code: 'io', message: 'denied by the adapter' },
    });
  });

  test('an Error over a value the adapter gave back is internal, whatever its class', async () => {
    const inner = memoryFs(exampleCopy());
    const odd = {
      some() {
        throw new Error('odd listing');
      },
    };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const c = keep(
        await serve({
          ...inner,
          list: (dir) =>
            dir === '' ? Promise.resolve(odd as never) : inner.list(dir),
        }),
      );
      const result = await c.call('get_entity', { entity: 'tag' });
      expect(result.structuredContent).toEqual({
        error: { code: 'internal', message: 'odd listing' },
      });
      expect(result.texts).toEqual(['internal: odd listing']);
      expect(logged.mock.calls).toEqual([
        ['Unexpected error in get_entity: odd listing'],
      ]);
    } finally {
      logged.mockRestore();
    }
  });

  test('a call that throws does not stop the next one', async () => {
    const c = keep(await serve(exampleCopy()));
    const failed = c.call('get_entity', { entity: 'nope' });
    const next = c.call('get_entity', { entity: 'tag' });
    expect((await failed).isError).toBe(true);
    expect((await next).isError).toBe(false);
  });

  describe('던질 수 없는 처리기 (3단계 리뷰)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    /** An adapter whose writes reject with `value`. */
    const writesRejectWith = (value: unknown): FileSystemAdapter => ({
      ...memoryFs(exampleCopy()),
      writeText: () => Promise.reject(value),
    });

    test.each([
      [
        'a revoked Proxy',
        () => {
          const { proxy, revoke } = Proxy.revocable({}, {});
          revoke();
          return proxy;
        },
      ],
      [
        'a Proxy whose traps throw',
        () =>
          new Proxy(
            {},
            {
              getPrototypeOf() {
                throw new Error('trap');
              },
              has() {
                throw new Error('trap');
              },
              get() {
                throw new Error('trap');
              },
            },
          ),
      ],
    ])(
      '%s thrown by the adapter is internal with "unknown error", one stderr line',
      async (_name, make) => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const c = keep(await serve(writesRejectWith(make())));
        const result = await c.call('create_entity', { name: '가', id: 'ga' });
        expect(result.isError).toBe(true);
        expect(result.structuredContent).toEqual({
          error: { code: 'internal', message: 'unknown error' },
        });
        expect(logged.mock.calls).toEqual([
          ['Unexpected error in create_entity: unknown error'],
        ]);
      },
    );

    test('an input check that throws is internal, not a protocol error', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.resetModules();
      vi.doMock('./input.js', () => ({
        inputProblem: () => {
          throw new Error('the check broke');
        },
      }));
      try {
        const fresh = await import('./server.js');
        const c = keep(
          await connect(
            fresh
              .createServer({ ...FIXED, fs: memoryFs(exampleCopy()) })
              .newMcpServer(),
          ),
        );
        const result = await c.call('list_entities', {});
        expect(result.structuredContent).toEqual({
          error: { code: 'internal', message: 'the check broke' },
        });
        expect(logged.mock.calls).toEqual([
          ['Unexpected error in list_entities: the check broke'],
        ]);
      } finally {
        vi.doUnmock('./input.js');
        vi.resetModules();
      }
    });

    test('a refusal of an earlier call is not io later: the message cut at 500, the stderr line on one line', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const shared = new Error(`${'a'.repeat(300)}\n${'b'.repeat(300)}`);
      const inner = memoryFs(exampleCopy());
      let lists = 0;
      const fs: FileSystemAdapter = {
        ...inner,
        list(dir) {
          if (dir !== '') return inner.list(dir);
          lists += 1;
          if (lists === 1) return Promise.reject(shared);
          return Promise.resolve([
            {
              get name(): string {
                throw shared;
              },
              kind: 'directory',
            },
          ] as never);
        },
      };
      const c = keep(await serve(fs));
      const message = `${'a'.repeat(300)}\n${'b'.repeat(199)}…`;
      expect((await c.call('list_entities', {})).structuredContent).toEqual({
        error: { code: 'io', message },
      });
      expect(logged).not.toHaveBeenCalled();
      expect((await c.call('list_entities', {})).structuredContent).toEqual({
        error: { code: 'internal', message },
      });
      expect(logged.mock.calls).toEqual([
        [
          `Unexpected error in list_entities: ${'a'.repeat(300)}\\n${'b'.repeat(199)}…`,
        ],
      ]);
    });
  });
});

describe('guardAdapter', () => {
  test('a cause that throws when read, or an "in" that throws, is not known and throws nothing', () => {
    const guarded = guardAdapter(memoryFs({}));
    const getter = {
      get cause(): unknown {
        throw new Error('no');
      },
    };
    const trap = new Proxy(
      {},
      {
        has() {
          throw new Error('no');
        },
      },
    );
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    for (const value of [
      getter,
      trap,
      proxy,
      new Error('x', { cause: trap }),
    ]) {
      expect(guarded.rejectedByAdapter(value)).toBe(false);
    }
  });

  test('a value the adapter rejected with is known, and passes on unchanged', async () => {
    const fs = guardAdapter(memoryFs({ 'a.txt': 'x' }));
    fs.startCall();
    const error = await fs.readText('nope.txt').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FileNotFoundError);
    expect(fs.rejectedByAdapter(error)).toBe(true);
  });

  test('an error with a rejected value as its cause is known', async () => {
    const fs = guardAdapter(memoryFs({}));
    fs.startCall();
    const error = await fs.readText('nope.txt').catch((e: unknown) => e);
    const outer = new Error('Cannot save', {
      cause: new Error('inner', { cause: error }),
    });
    expect(fs.rejectedByAdapter(outer)).toBe(true);
  });

  test('a TypeError over a value the adapter gave back is not known', async () => {
    const fs = guardAdapter(malformedListFs(memoryFs({ 'a.txt': 'x' }), ''));
    fs.startCall();
    const entries = await fs.list('');
    const error = (() => {
      try {
        for (const entry of entries) entry.name.endsWith('.txt');
        return undefined;
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(TypeError);
    expect(fs.rejectedByAdapter(error)).toBe(false);
  });

  test('a rejection of an earlier call is not known', async () => {
    const fs = guardAdapter(memoryFs({}));
    fs.startCall();
    const error = await fs.readText('nope.txt').catch((e: unknown) => e);
    fs.startCall();
    expect(fs.rejectedByAdapter(error)).toBe(false);
  });

  test('a rejection the adapter throws at once is known too', async () => {
    const thrown = new Error('at once');
    const fs = guardAdapter({
      ...memoryFs({}),
      list: () => {
        throw thrown;
      },
    });
    fs.startCall();
    await expect(fs.list('')).rejects.toBe(thrown);
    expect(fs.rejectedByAdapter(thrown)).toBe(true);
  });

  test('values and calls pass through; a cause that loops ends', async () => {
    const fs = guardAdapter(memoryFs({ 'a.txt': 'x' }));
    fs.startCall();
    await fs.writeText('b.txt', 'y');
    expect(await fs.readText('b.txt')).toBe('y');
    await fs.remove('b.txt');
    expect((await fs.list('')).map((entry) => entry.name)).toEqual(['a.txt']);
    const loop: Error & { cause?: unknown } = new Error('loop');
    loop.cause = loop;
    expect(fs.rejectedByAdapter(loop)).toBe(false);
    expect(fs.rejectedByAdapter(undefined)).toBe(false);
  });
});

describe('대기열', () => {
  test('a task starts after the one before has settled, in order', async () => {
    const queue = createQueue();
    const log: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const one = queue(async () => {
      log.push('one starts');
      await held;
      log.push('one ends');
      return 1;
    });
    const two = queue(async () => {
      log.push('two starts');
      return 2;
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(log).toEqual(['one starts']);
    release();
    expect(await Promise.all([one, two])).toEqual([1, 2]);
    expect(log).toEqual(['one starts', 'one ends', 'two starts']);
  });

  test('a task that rejects passes its rejection on and the next still runs', async () => {
    const queue = createQueue();
    const failed = queue(() => Promise.reject(new Error('boom')));
    const next = queue(() => Promise.resolve('next'));
    await expect(failed).rejects.toThrow('boom');
    expect(await next).toBe('next');
  });
});
