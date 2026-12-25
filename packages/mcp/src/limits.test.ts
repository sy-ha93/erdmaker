import { createEditor, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, readAll, withFile } from '../testing/files.js';
import {
  changesetFile,
  D_ID,
  handChangeset,
  hugeText,
  over,
} from '../testing/fixtures.js';

// FR-14 "한도" (AC-19): the core counts its text limit over the whole batch,
// keys and written-in ids included.

/** Finds the longest `note` of `{ type: 'entity.create', name: 'x', note }` the core takes. */
async function search(): Promise<number> {
  const loaded = await loadModel(memoryFs(exampleCopy()), '');
  const takes = (n: number) =>
    createEditor(loaded.model).execute({
      type: 'batch',
      commands: [{ type: 'entity.create', name: 'x', note: hugeText(n) }],
    }).ok;
  let low = 0;
  let high = 4_000_001;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (takes(middle)) low = middle;
    else high = middle;
  }
  return low;
}

let found: Promise<number> | undefined;
/** `search()`, once for the file. */
const longestNote = (): Promise<number> => (found ??= search());

describe('AC-19 한도', () => {
  let open: Connected[] = [];
  const start = async (files = exampleCopy()) => {
    const c = await serve(over(files));
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('the longest note the core takes before the id is written in is 3,999,957', async () => {
    expect(await longestNote()).toBe(3_999_957);
  });

  test('create_entity with that note: invalid-command once its id is written in, and no changeset file', async () => {
    const c = await start();
    const result = await c.call('create_entity', {
      name: 'x',
      note: hugeText(await longestNote()),
    });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'invalid-command',
        message: 'command has more than 4000000 characters of text',
      },
    });
    expect(c.fs.counts.writeText).toBe(0);
    expect(
      Object.keys(await readAll(c.fs)).some((path) =>
        path.startsWith('.erdmaker/'),
      ),
    ).toBe(false);
  });

  test('ten code units shorter: taken, and apply_changeset writes it', async () => {
    const c = await start();
    const made = await c.call('create_entity', {
      name: 'x',
      note: hugeText((await longestNote()) - 10),
    });
    expect(made.isError).toBe(false);
    expect((made.structuredContent as { added: unknown[] }).added).toEqual([
      {
        type: 'entity.create',
        name: 'x',
        note: hugeText(3_999_947),
        id: 'x',
      },
    ]);
    const applied = await c.call('apply_changeset', {});
    expect(applied.structuredContent).toMatchObject({
      applied: true,
      written: ['entities/x.yaml'],
    });
  });

  test('a changeset of 20,000 commands and one more: invalid-command, the file as it was', async () => {
    const commands = Array.from({ length: 20_000 }, (_, i) => ({
      type: 'entity.update',
      id: 'tag',
      set: { name: `태그${i}` },
    }));
    const text = handChangeset(commands);
    const c = await start(withFile(exampleCopy(), changesetFile(D_ID), text));
    const result = await c.call('rename', {
      kind: 'entity',
      id: 'tag',
      name: '꼬리표',
      changeset: D_ID,
    });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'invalid-command',
        message: '/commands must NOT have more than 20000 items',
      },
    });
    expect(await c.fs.readText(changesetFile(D_ID))).toBe(text);
    expect(c.fs.counts.writeText).toBe(0);
  });
});
