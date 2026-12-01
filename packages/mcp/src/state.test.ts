import { afterEach, describe, expect, test } from 'vitest';
import { createServer } from './index.js';
import { createQueue } from './queue.js';
import { connect, FIXED, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, readAll } from '../testing/files.js';
import { changesetFile, D_ID, over } from '../testing/fixtures.js';
import { faultyFs, gatedFs } from '../testing/fs.js';

type Json = Record<string, unknown>;

/** The changeset files of the example model in the opened folder. */
const changesets = async (fs: Parameters<typeof readAll>[0]) =>
  Object.keys(await readAll(fs)).filter((path) =>
    path.startsWith('.erdmaker/changesets/'),
  );

const sent = (result: { structuredContent: unknown }) =>
  result.structuredContent as Json & {
    changeset: { id: string; commands: number; created: boolean };
  };

describe('AC-11 상태의 자리와 대기열', () => {
  let open: Connected[] = [];
  const link = async (server: ReturnType<typeof createServer>) => {
    const c = await connect(server.newMcpServer());
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('two McpServers of one server object share the open changeset', async () => {
    const fs = over(exampleCopy());
    const server = createServer({ ...FIXED, fs });
    const first = await link(server);
    const second = await link(server);
    const made = sent(
      await first.call('create_entity', { name: '가', id: 'ga' }),
    );
    expect(made.changeset).toMatchObject({
      id: D_ID,
      commands: 1,
      created: true,
    });
    const joined = sent(
      await second.call('add_attribute', {
        entity: 'ga',
        name: '번호',
        id: 'no',
      }),
    );
    expect(joined.changeset).toMatchObject({
      id: D_ID,
      commands: 2,
      created: false,
    });
    expect(await changesets(fs)).toEqual([changesetFile(D_ID)]);
  });

  test('a new server object starts with no open changeset: a new changeset', async () => {
    const fs = over(exampleCopy());
    await (
      await link(createServer({ ...FIXED, fs }))
    ).call('create_entity', {
      name: '가',
      id: 'ga',
    });
    const later = await link(
      createServer({ ...FIXED, fs, random: () => '000001' }),
    );
    const made = sent(
      await later.call('create_entity', { name: '나', id: 'na' }),
    );
    expect(made.changeset).toMatchObject({
      id: '20261201t093012z-000001',
      commands: 1,
      created: true,
    });
    expect(await changesets(fs)).toEqual([
      changesetFile('20261201t093012z-000001'),
      changesetFile(D_ID),
    ]);
  });

  test('a new server object joins the earlier changeset when given its id', async () => {
    const fs = over(exampleCopy());
    await (
      await link(createServer({ ...FIXED, fs }))
    ).call('create_entity', {
      name: '가',
      id: 'ga',
    });
    const later = await link(createServer({ ...FIXED, fs }));
    const joined = sent(
      await later.call('create_entity', {
        name: '나',
        id: 'na',
        changeset: D_ID,
      }),
    );
    expect(joined.changeset).toMatchObject({
      id: D_ID,
      commands: 2,
      created: false,
    });
    const again = sent(
      await later.call('create_entity', { name: '다', id: 'da' }),
    );
    expect(again.changeset).toMatchObject({
      id: D_ID,
      commands: 3,
      created: false,
    });
    expect(await changesets(fs)).toEqual([changesetFile(D_ID)]);
  });

  test('newChangeset: true on the same server object makes a second file', async () => {
    const fs = over(exampleCopy());
    let n = 0;
    const server = createServer({
      ...FIXED,
      fs,
      random: () => ['3f9a1c', '000001'][n++]!,
    });
    const first = await link(server);
    const second = await link(server);
    await first.call('create_entity', { name: '가', id: 'ga' });
    const made = sent(
      await second.call('create_entity', {
        name: '나',
        id: 'na',
        newChangeset: true,
      }),
    );
    expect(made.changeset).toMatchObject({ commands: 1, created: true });
    expect(await changesets(fs)).toHaveLength(2);
    const joined = sent(
      await first.call('create_entity', { name: '다', id: 'da' }),
    );
    expect(joined.changeset).toMatchObject({
      id: '20261201t093012z-000001',
      commands: 2,
      created: false,
    });
  });

  test('the shared queue: a call of the second McpServer waits for the first, and both land in one changeset in the order sent', async () => {
    const fs = gatedFs(memoryFs(exampleCopy()));
    const server = createServer({ ...FIXED, fs });
    const first = await link(server);
    const second = await link(server);
    const gate = fs.gate(changesetFile(D_ID));
    const one = first.call('create_entity', { name: '가', id: 'ga' });
    await gate.reached;
    const callsBefore = fs.total();
    const two = second.call('create_entity', { name: '나', id: 'na' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(fs.total()).toBe(callsBefore);
    gate.release();
    const [a, b] = await Promise.all([one, two]);
    expect(sent(a).changeset).toMatchObject({ commands: 1, created: true });
    expect(sent(b).changeset).toMatchObject({
      id: D_ID,
      commands: 2,
      created: false,
    });
    expect(await changesets(fs)).toEqual([changesetFile(D_ID)]);
    const file = JSON.parse(await fs.readText(changesetFile(D_ID))) as {
      commands: Json[];
    };
    expect(file.commands.map((command) => command.id)).toEqual(['ga', 'na']);
  });

  test('after a call that fails the next call of another McpServer still runs and answers', async () => {
    const fs = faultyFs(memoryFs(exampleCopy()));
    const server = createServer({ ...FIXED, fs });
    const first = await link(server);
    const second = await link(server);
    fs.failWrite.add(changesetFile(D_ID));
    const failing = first.call('create_entity', { name: '가', id: 'ga' });
    const next = second.call('get_entity', { entity: 'tag' });
    const [failed, answered] = await Promise.all([failing, next]);
    expect(failed.structuredContent).toEqual({
      error: {
        code: 'io',
        message: `EACCES: permission denied, open '${changesetFile(D_ID)}'`,
      },
    });
    expect(answered.isError).toBe(false);
    fs.failWrite.clear();
    const made = sent(
      await second.call('create_entity', { name: '나', id: 'na' }),
    );
    expect(made.changeset).toMatchObject({
      id: D_ID,
      commands: 1,
      created: true,
    });
  });

  test('the queue itself: a task that throws does not stop the next', async () => {
    const queue = createQueue();
    const failed = queue(() => Promise.reject(new Error('no')));
    const next = queue(() => Promise.resolve('yes'));
    await expect(failed).rejects.toThrow('no');
    await expect(next).resolves.toBe('yes');
  });
});
