import { resolve } from 'node:path';
import type { FileSystemAdapter } from '@erdmaker/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, test } from 'vitest';
import { main, parseArgs, type MainDeps } from './main.js';
import { connect, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, readAll } from '../testing/files.js';
import { D4 } from '../testing/fixtures.js';

type Json = Record<string, unknown>;
type Sent = { id: string; file: string; commands: number; created: boolean };

const USAGE = 'Usage: erdmaker-mcp [<dir>] [--auto-apply]';

/** A `stat` failure the way `node:fs/promises` gives one. */
const statError = (code: string, message: string): Error =>
  Object.assign(new Error(message), { code });

/** What a run of `main` did through its fake dependencies. */
interface Run {
  lines: string[];
  exits: number[];
  /** The folders `fileSystem` was asked for. */
  opened: string[];
  /** The factories `serve` was given. */
  factories: (() => McpServer)[];
  /** The handler given to `onCrash`, once it was. */
  crash?: (error: unknown) => void;
}

/** Fake dependencies; `stat` and `serve` as given, the rest noted in `run`. */
function fake(
  run: Run,
  options: {
    stat?: MainDeps['stat'];
    serve?: MainDeps['serve'];
    fs?: () => FileSystemAdapter;
  } = {},
): MainDeps {
  return {
    stat: options.stat ?? (async () => ({ isDirectory: () => true })),
    fileSystem(dir) {
      run.opened.push(dir);
      return (options.fs ?? (() => memoryFs({})))();
    },
    serve:
      options.serve ??
      (async (factory) => {
        run.factories.push(factory);
      }),
    writeError: (line) => run.lines.push(line),
    exit: (code) => run.exits.push(code),
    onCrash(handler) {
      run.crash = handler;
    },
  };
}

const newRun = (): Run => ({
  lines: [],
  exits: [],
  opened: [],
  factories: [],
});

describe('AC-13 시작과 공장', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('stat refused with EACCES: "Cannot read <dir>: <reason>", exit 2, nothing served', async () => {
    const run = newRun();
    const stat = async () => {
      throw statError('EACCES', "EACCES: permission denied, stat 'locked'");
    };
    await main(['locked'], fake(run, { stat }));
    expect(run.lines).toEqual([
      "Cannot read locked: EACCES: permission denied, stat 'locked'",
    ]);
    expect(run.exits).toEqual([2]);
    expect(run.opened).toEqual([]);
    expect(run.factories).toEqual([]);
  });

  test('the reason of a stat failure is cut at 500 code points', async () => {
    const run = newRun();
    const stat = async () => {
      throw statError('EIO', `${'가'.repeat(499)}😀😀`);
    };
    await main(['d'], fake(run, { stat }));
    expect(run.lines).toEqual([`Cannot read d: ${'가'.repeat(499)}😀…`]);
    expect(run.exits).toEqual([2]);
  });

  test.each(['ENOENT', 'ENOTDIR'])(
    'stat refused with %s: "Not a folder: <dir>", exit 2',
    async (code) => {
      const run = newRun();
      const stat = async () => {
        throw statError(code, `${code}: no such file or directory`);
      };
      await main(['gone', '--auto-apply'], fake(run, { stat }));
      expect(run.lines).toEqual(['Not a folder: gone']);
      expect(run.exits).toEqual([2]);
      expect(run.factories).toEqual([]);
    },
  );

  test('something that is not a folder: "Not a folder: <dir>", exit 2', async () => {
    const run = newRun();
    const stat = async () => ({ isDirectory: () => false });
    await main(['model.yaml'], fake(run, { stat }));
    expect(run.lines).toEqual(['Not a folder: model.yaml']);
    expect(run.exits).toEqual([2]);
    expect(run.opened).toEqual([]);
  });

  test('the lines go through the one-line rule', async () => {
    const run = newRun();
    const stat = async () => ({ isDirectory: () => false });
    await main(['a\nb'], fake(run, { stat }));
    expect(run.lines).toEqual(['Not a folder: a\\nb']);
  });

  test.each([
    [['a', 'b']],
    [['--auto-apply', '--auto-apply']],
    [['-x']],
    [['']],
    [['a', '--auto-apply', '--verbose']],
  ])('%j: the usage line, exit 2, no stat', async (argv) => {
    const run = newRun();
    let stats = 0;
    const stat = async () => {
      stats += 1;
      return { isDirectory: () => true };
    };
    await main(argv, fake(run, { stat }));
    expect(run.lines).toEqual([USAGE]);
    expect(run.exits).toEqual([2]);
    expect(stats).toBe(0);
  });

  test('the start line: the absolute folder and auto-apply off; one stat, no exit', async () => {
    const run = newRun();
    const seen: string[] = [];
    const stat = async (path: string) => {
      seen.push(path);
      return { isDirectory: () => true };
    };
    await main(['models/shop'], fake(run, { stat }));
    expect(seen).toEqual(['models/shop']);
    expect(run.lines).toEqual([
      `erdmaker-mcp: serving ${resolve('models/shop')} (auto-apply off)`,
    ]);
    expect(run.exits).toEqual([]);
    expect(run.factories).toHaveLength(1);
  });

  test('--auto-apply in any place: auto-apply on; no folder: the current one', async () => {
    const run = newRun();
    await main(['--auto-apply'], fake(run));
    expect(run.lines).toEqual([
      `erdmaker-mcp: serving ${process.cwd()} (auto-apply on)`,
    ]);
    expect(run.exits).toEqual([]);
  });

  test('serve throws: the start line, then "Unexpected error: <message>", exit 2', async () => {
    const run = newRun();
    const serve = async () => {
      throw new Error('stdin\nis gone');
    };
    await main(['/srv/models'], fake(run, { serve }));
    expect(run.lines).toEqual([
      'erdmaker-mcp: serving /srv/models (auto-apply off)',
      'Unexpected error: stdin\\nis gone',
    ]);
    expect(run.exits).toEqual([2]);
  });

  test('a crash after the start: one "Unexpected error" line, exit 2', async () => {
    const run = newRun();
    await main(['/srv/models'], fake(run));
    expect(run.crash).toBeTypeOf('function');
    run.crash!(new TypeError('x'.repeat(501)));
    expect(run.lines).toEqual([
      'erdmaker-mcp: serving /srv/models (auto-apply off)',
      `Unexpected error: ${'x'.repeat(500)}…`,
    ]);
    expect(run.exits).toEqual([2]);
  });

  test('the factory called twice: two McpServers over one server object share the open changeset', async () => {
    const run = newRun();
    const fs = memoryFs(exampleCopy());
    await main(['/srv/models'], fake(run, { fs: () => fs }));
    expect(run.opened).toEqual(['/srv/models']);
    expect(run.factories).toHaveLength(1);
    const factory = run.factories[0]!;
    const first = await connect(factory());
    const second = await connect(factory());
    open.push(first, second);
    const made = (await first.call('create_entity', D4))
      .structuredContent as Json & {
      changeset: Sent;
    };
    expect(made.changeset).toMatchObject({ commands: 4, created: true });
    const joined = (
      await second.call('add_attribute', {
        entity: 'delivery',
        name: '메모',
        id: 'memo',
      })
    ).structuredContent as Json & {
      changeset: Sent;
    };
    expect(joined.changeset).toEqual({
      ...made.changeset,
      commands: 5,
      created: false,
    });
    expect(
      Object.keys(await readAll(fs)).filter((path) =>
        path.startsWith('.erdmaker/changesets/'),
      ),
    ).toEqual([made.changeset.file]);
  });
});

describe('인자 읽기', () => {
  test.each([
    [[], { ok: true, dir: '.', autoApply: false }],
    [['d'], { ok: true, dir: 'd', autoApply: false }],
    [['d', '--auto-apply'], { ok: true, dir: 'd', autoApply: true }],
    [['--auto-apply', 'd'], { ok: true, dir: 'd', autoApply: true }],
    [['./-x'], { ok: true, dir: './-x', autoApply: false }],
    [['a', 'b'], { ok: false, line: USAGE }],
    [['--auto-apply=1'], { ok: false, line: USAGE }],
    [['-'], { ok: false, line: USAGE }],
    [['--'], { ok: false, line: USAGE }],
    [['--', 'd'], { ok: false, line: USAGE }],
  ])('%j → %j', (argv, want) => {
    expect(parseArgs(argv)).toEqual(want);
  });
});
