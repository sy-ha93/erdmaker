import { execFile, spawn, type ChildProcess } from 'node:child_process';
import {
  cp,
  mkdir,
  symlink,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';

// FR-14 "stdio", FR-01, FR-12: the built bin as a child process, spoken to
// with JSON-RPC lines written by hand. Children are killed after each test,
// passed or not; every folder is a copy under a new temporary folder.

const PACKAGE_DIR = fileURLToPath(new URL('../', import.meta.url));
const REPO_DIR = fileURLToPath(new URL('../../../', import.meta.url));
const EXAMPLE_DIR = join(REPO_DIR, 'format/v0/examples/shop');
const CLI_BIN = join(REPO_DIR, 'packages/cli/dist/bin.js');

const USAGE = 'Usage: erdmaker-mcp [<dir>] [--auto-apply]';

/** The limit of every test that runs a child process. */
const CHILD_MS = 30_000;

/** The tools in the order of appendix A. */
const TOOLS = [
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

type Json = Record<string, unknown>;

let bin = '';
let base = '';
const children = new Set<ChildProcess>();

/** Kills every child still running. */
function killAll(): void {
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
  }
  children.clear();
}

beforeAll(async () => {
  const manifest = JSON.parse(
    await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'),
  ) as { bin: Record<string, string> };
  bin = join(PACKAGE_DIR, manifest.bin['erdmaker-mcp']!);
  base = await mkdtemp(join(tmpdir(), 'erdmaker-mcp-'));
});

/** SDK clients over a stdio transport (each owns a child): closed after each test. */
const clients = new Set<Client>();

afterEach(async () => {
  for (const client of clients) await client.close().catch(() => undefined);
  clients.clear();
  killAll();
});

afterAll(async () => {
  killAll();
  await rm(base, { recursive: true, force: true });
});

let folders = 0;

/** A new empty folder under the test's temporary folder. */
async function folder(): Promise<string> {
  folders += 1;
  const dir = join(base, String(folders));
  await mkdir(dir);
  return dir;
}

/** A copy of the example model in a new folder. */
async function exampleCopy(): Promise<string> {
  const dir = await folder();
  await cp(EXAMPLE_DIR, dir, { recursive: true });
  return dir;
}

interface Ended {
  code: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
}

interface Session {
  /** Writes one JSON-RPC message as a line on the child's stdin. */
  send(message: Json): void;
  /** The response to the request `id`, once it is on stdout. */
  response(id: number): Promise<Json>;
  /** Sends a request and waits for its response. */
  request(id: number, method: string, params?: Json): Promise<Json>;
  /** Closes stdin and waits for the child to end. */
  end(): Promise<Ended>;
  /** Waits for the child to end without touching stdin. */
  ended: Promise<Ended>;
  /** The child itself. */
  child: ChildProcess;
}

/** Starts the bin with `args` in `cwd` (the repository root by default). */
function start(
  args: readonly string[],
  cwd = REPO_DIR,
  nodeArgs: readonly string[] = [],
): Session {
  const child = spawn(process.execPath, [...nodeArgs, bin, ...args], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  children.add(child);
  let stdout = '';
  let stderr = '';
  let pending = '';
  const responses = new Map<number, Json>();
  const waiting = new Map<number, (message: Json) => void>();
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (text: string) => {
    stdout += text;
    pending += text;
    let at = pending.indexOf('\n');
    while (at >= 0) {
      const line = pending.slice(0, at);
      pending = pending.slice(at + 1);
      at = pending.indexOf('\n');
      let message: Json;
      try {
        message = JSON.parse(line) as Json;
      } catch {
        continue;
      }
      if (typeof message.id === 'number') {
        responses.set(message.id, message);
        waiting.get(message.id)?.(message);
      }
    }
  });
  child.stderr.on('data', (text: string) => (stderr += text));
  child.stdin.on('error', () => undefined);
  const ended = new Promise<Ended>((done) =>
    child.on('close', (code, signal) => done({ code, signal, stdout, stderr })),
  );
  const session: Session = {
    send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    response(id) {
      const seen = responses.get(id);
      if (seen !== undefined) return Promise.resolve(seen);
      return new Promise((done) => waiting.set(id, done));
    },
    request(id, method, params) {
      session.send({
        jsonrpc: '2.0',
        id,
        method,
        ...(params === undefined ? {} : { params }),
      });
      return session.response(id);
    },
    end() {
      child.stdin.end();
      return ended;
    },
    ended,
    child,
  };
  return session;
}

/** `initialize` and `notifications/initialized`; the response to `initialize`. */
async function initialize(session: Session): Promise<Json> {
  const response = await session.request(1, 'initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'claude-code', version: '2.1.333' },
  });
  session.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  return response;
}

/** `tools/call` of `name` with `args`; its `structuredContent` and `isError`. */
async function call(
  session: Session,
  id: number,
  name: string,
  args: Json,
): Promise<{ isError: boolean; structuredContent: Json }> {
  const response = await session.request(id, 'tools/call', {
    name,
    arguments: args,
  });
  const result = response.result as Json;
  return {
    isError: result.isError === true,
    structuredContent: result.structuredContent as Json,
  };
}

/** The start line of FR-01. */
const startLine = (dir: string, on = false) =>
  `erdmaker-mcp: serving ${dir} (auto-apply ${on ? 'on' : 'off'})\n`;

/** Every `$ref` key anywhere in `value`. */
function refs(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((n, v) => n + refs(v), 0);
  if (value === null || typeof value !== 'object') return 0;
  return Object.entries(value).reduce(
    (n, [key, v]) => n + (key === '$ref' ? 1 : 0) + refs(v),
    0,
  );
}

/** Appendix D, call 4. */
const D4 = {
  name: '배송',
  physical: { name: 'DELIVERY' },
  title: '배송 엔터티 추가',
  attributes: [
    {
      name: '배송번호',
      domain: 'number',
      nullable: false,
      physical: { name: 'DLVR_NO' },
      primaryKey: true,
    },
    { name: '배송일시', domain: 'datetime', physical: { name: 'DLVR_DTM' } },
  ],
};

/** Runs a child to its end: `node <file> <args>` in `cwd`. */
function runNode(
  args: readonly string[],
  cwd = REPO_DIR,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = execFile(
      process.execPath,
      [...args],
      { cwd },
      (error, stdout, stderr) => {
        const code =
          error === null
            ? 0
            : typeof error.code === 'number'
              ? error.code
              : null;
        done({ code, stdout, stderr });
      },
    );
    children.add(child);
  });
}

describe('AC-13 erdmaker-mcp: stdio', { timeout: CHILD_MS }, () => {
  /** One session over a copy of the example: initialize, tools/list, two calls, stdin closed. */
  let dir = '';
  let init: Json = {};
  let list: Json = {};
  let read: { isError: boolean; structuredContent: Json };
  let made: { isError: boolean; structuredContent: Json };
  let ended: Ended;

  beforeAll(async () => {
    dir = await exampleCopy();
    const session = start([dir]);
    init = await initialize(session);
    list = await session.request(2, 'tools/list');
    read = await call(session, 3, 'get_entity', { entity: 'order' });
    made = await call(session, 4, 'create_entity', D4);
    ended = await session.end();
  }, 30_000);

  test('AC-13 stdin closed after every response: exit 0', () => {
    expect(ended.signal).toBeNull();
    expect(ended.code).toBe(0);
  });

  test('AC-13 every stdout line is a JSON-RPC message, one response per request', () => {
    expect(ended.stdout.endsWith('\n')).toBe(true);
    const lines = ended.stdout.slice(0, -1).split('\n');
    const messages = lines.map((line) => JSON.parse(line) as Json);
    for (const message of messages) expect(message.jsonrpc).toBe('2.0');
    expect(messages.map((message) => message.id).sort()).toEqual([1, 2, 3, 4]);
  });

  test('AC-13 stderr is the start line alone', () => {
    expect(ended.stderr).toBe(startLine(dir));
  });

  test('AC-13 initialize: the server info and tools.listChanged false', () => {
    const result = init.result as Json;
    expect(result.serverInfo).toMatchObject({
      name: 'erdmaker',
      version: '0.0.0',
    });
    expect(result.capabilities).toEqual({ tools: { listChanged: false } });
  });

  test('AC-13 tools/list: the twenty-nine tools, no $ref in any input schema', () => {
    const tools = (list.result as { tools: Json[] }).tools;
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS);
    expect(refs(tools.map((tool) => tool.inputSchema))).toBe(0);
  });

  test('AC-13 a read call answers from the copy', () => {
    expect(read.isError).toBe(false);
    const entity = read.structuredContent.entity as Json;
    expect(entity.id).toBe('order');
    expect((entity.keys as Json[])[0]).toEqual({
      id: 'pk',
      kind: 'primary',
      attributes: ['ord_no'],
    });
  });

  test('AC-14 an edit call: a changeset file and .erdmaker/.gitignore "*\\n" in the model folder', async () => {
    expect(made.isError).toBe(false);
    const changeset = made.structuredContent.changeset as Json;
    expect(changeset).toMatchObject({ commands: 4, created: true });
    expect(await readdir(join(dir, '.erdmaker'))).toEqual([
      '.gitignore',
      'changesets',
    ]);
    expect(await readFile(join(dir, '.erdmaker/.gitignore'), 'utf8')).toBe(
      '*\n',
    );
    expect(await readdir(join(dir, '.erdmaker/changesets'))).toEqual([
      `${changeset.id as string}.json`,
    ]);
    expect(await readdir(join(dir, 'entities'))).not.toContain('delivery.yaml');
  });
});

describe('AC-13 erdmaker-mcp: 시작', { timeout: CHILD_MS }, () => {
  test('AC-13 stdin closed at once: exit 0, stdout empty, the start line, nothing written', async () => {
    const dir = await exampleCopy();
    const ended = await start([dir]).end();
    expect(ended).toEqual({
      code: 0,
      signal: null,
      stdout: '',
      stderr: startLine(dir),
    });
    expect(await readdir(dir)).not.toContain('.erdmaker');
  });

  test('AC-13 --auto-apply before the folder: auto-apply on, the edit writes the model', async () => {
    const dir = await exampleCopy();
    const session = start(['--auto-apply', dir]);
    await initialize(session);
    const made = await call(session, 2, 'create_entity', D4);
    const ended = await session.end();
    expect(ended.code).toBe(0);
    expect(ended.stderr).toBe(startLine(dir, true));
    expect(made.isError).toBe(false);
    expect(made.structuredContent).toMatchObject({
      applied: true,
      written: ['entities/delivery.yaml'],
    });
    expect(await readdir(dir)).not.toContain('.erdmaker');
  });

  test('AC-13 no folder: the current folder, as node prints process.cwd() there', async () => {
    const dir = await exampleCopy();
    const cwd = await runNode(['-p', 'process.cwd()'], dir);
    expect(cwd.code).toBe(0);
    const ended = await start([], dir).end();
    expect(ended.code).toBe(0);
    expect(ended.stderr).toBe(startLine(cwd.stdout.slice(0, -1)));
  });

  test('AC-13 a folder with no model: it starts, lists 29 tools, validate_model is no-model', async () => {
    const dir = await folder();
    const session = start([dir]);
    await initialize(session);
    const list = await session.request(2, 'tools/list');
    const checked = await call(session, 3, 'validate_model', {});
    const ended = await session.end();
    expect(ended.code).toBe(0);
    expect(ended.stderr).toBe(startLine(dir));
    expect((list.result as { tools: Json[] }).tools).toHaveLength(29);
    expect(checked).toEqual({
      isError: true,
      structuredContent: {
        error: {
          code: 'no-model',
          message: 'No model found in the opened folder',
        },
      },
    });
    expect(await readdir(dir)).toEqual([]);
  });

  test.each([
    ['two folders', ['a', 'b']],
    ['two --auto-apply', ['--auto-apply', '--auto-apply']],
    ['an option it does not know', ['-x']],
    ['an empty argument', ['']],
  ])('AC-13 %s: the usage line, exit 2, stdout empty', async (_name, args) => {
    const ended = await start(args).ended;
    expect(ended).toEqual({
      code: 2,
      signal: null,
      stdout: '',
      stderr: `${USAGE}\n`,
    });
  });

  test('AC-13 a folder that is not there: "Not a folder: <dir>", exit 2', async () => {
    const dir = join(await folder(), 'nope');
    const ended = await start([dir]).ended;
    expect(ended).toEqual({
      code: 2,
      signal: null,
      stdout: '',
      stderr: `Not a folder: ${dir}\n`,
    });
  });

  test('AC-13 a file: "Not a folder: <dir>" as given, exit 2', async () => {
    const dir = await exampleCopy();
    const ended = await start(['model.yaml'], dir).ended;
    expect(ended).toEqual({
      code: 2,
      signal: null,
      stdout: '',
      stderr: 'Not a folder: model.yaml\n',
    });
  });
});

describe('AC-14 변경안 폴더와 CLI', { timeout: CHILD_MS }, () => {
  test('AC-14 erdmaker validate gives the same output and exit code with and without .erdmaker/', async () => {
    const dir = await exampleCopy();
    const session = start([dir]);
    await initialize(session);
    const made = await call(session, 2, 'create_entity', D4);
    expect((await session.end()).code).toBe(0);
    expect(made.isError).toBe(false);
    expect(await readFile(join(dir, '.erdmaker/.gitignore'), 'utf8')).toBe(
      '*\n',
    );
    const withFolder = await runNode([CLI_BIN, 'validate', dir]);
    await rm(join(dir, '.erdmaker'), { recursive: true });
    const without = await runNode([CLI_BIN, 'validate', dir]);
    expect(withFolder).toEqual(without);
    expect(without).toEqual({
      code: 0,
      stdout:
        'OK: 10 entities, 11 relationships, 1 subtype clusters, 3 subject areas, 2 layouts, 5 words, 4 terms, 8 domains\n',
      stderr: '',
    });
  });

  test('AC-14 a .gitignore that is there stays as it is', async () => {
    const dir = await exampleCopy();
    await mkdir(join(dir, '.erdmaker'));
    await writeFile(join(dir, '.erdmaker/.gitignore'), 'changesets/\n');
    const session = start([dir]);
    await initialize(session);
    const made = await call(session, 2, 'create_entity', D4);
    expect((await session.end()).code).toBe(0);
    expect(made.isError).toBe(false);
    expect(await readFile(join(dir, '.erdmaker/.gitignore'), 'utf8')).toBe(
      'changesets/\n',
    );
  });
});

describe('2026-07-28 클라이언트', { timeout: CHILD_MS }, () => {
  test('a client pinned to 2026-07-28 over stdio: the author takes the client info of the request envelope', async () => {
    const dir = await exampleCopy();
    const client = new Client({ name: 'modern-client', version: '9.9' }, {
      versionNegotiation: { mode: { pin: '2026-07-28' } },
    } as never);
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bin, dir],
      stderr: 'pipe',
    });
    clients.add(client);
    try {
      await client.connect(transport);
      const result = await client.callTool({
        name: 'rename',
        arguments: { kind: 'entity', id: 'tag', name: '꼬리표' },
      });
      expect(result.isError).not.toBe(true);
      const id = (result.structuredContent as { changeset: { id: string } })
        .changeset.id;
      const file = JSON.parse(
        await readFile(join(dir, '.erdmaker/changesets', `${id}.json`), 'utf8'),
      ) as Json;
      expect(file.author).toEqual({
        tool: 'erdmaker-mcp',
        toolVersion: '0.0.0',
        client: 'modern-client',
        clientVersion: '9.9',
      });
    } finally {
      await client.close();
    }
  });
});

describe('6단계 리뷰: 프로세스', { timeout: CHILD_MS }, () => {
  /** stdout as its JSON-RPC lines; throws on a line that is not one. */
  const jsonRpcLines = (stdout: string) =>
    stdout
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const message = JSON.parse(line) as Json;
        expect(message.jsonrpc).toBe('2.0');
        return message;
      });

  test.each([
    [
      'an exception',
      "setTimeout(() => { throw new Error('boom\\nx'); }, 50);",
      'Unexpected error: boom\\nx',
    ],
    [
      'a rejection',
      "setTimeout(() => { Promise.reject(new RangeError('rej')); }, 50);",
      'Unexpected error: rej',
    ],
    // Node's default turns an unhandled rejection into an uncaught
    // exception; this mode leaves it to the unhandledRejection handler alone.
    [
      'a rejection with --unhandled-rejections=warn-with-error-code',
      "setTimeout(() => { Promise.reject(new RangeError('rej')); }, 50);",
      'Unexpected error: rej',
      ['--unhandled-rejections=warn-with-error-code'],
    ],
  ] as [string, string, string, string[]?][])(
    '%s after the start: exit 2, the start line and one Unexpected error line, stdout JSON-RPC only',
    async (_name, code, line, flags = []) => {
      const dir = await exampleCopy();
      const crash = join(await folder(), 'crash.cjs');
      // Armed by the first stdout write (the answer to initialize), so the
      // crash comes after the start and the answer, never before.
      await writeFile(
        crash,
        [
          'const write = process.stdout.write.bind(process.stdout);',
          'let armed = true;',
          'process.stdout.write = (...args) => {',
          '  const done = write(...args);',
          '  if (armed) {',
          '    armed = false;',
          `    ${code}`,
          '  }',
          '  return done;',
          '};',
          '',
        ].join('\n'),
      );
      const session = start([dir], REPO_DIR, [...flags, '--require', crash]);
      const response = await initialize(session);
      expect(response.result).toBeDefined();
      const ended = await session.ended;
      expect(ended.code).toBe(2);
      expect(ended.signal).toBeNull();
      expect(ended.stderr).toBe(`${startLine(dir).slice(0, -1)}\n${line}\n`);
      expect(jsonRpcLines(ended.stdout).map((m) => m.id)).toEqual([1]);
    },
  );

  test('a closed stderr does not end the server: initialize answers, stdin closed: exit 0', async () => {
    const dir = await exampleCopy();
    const session = start([dir]);
    session.child.stderr!.destroy();
    const response = await initialize(session);
    expect((response.result as Json).serverInfo).toMatchObject({
      name: 'erdmaker',
    });
    const ended = await session.end();
    expect(ended.code).toBe(0);
  });

  test('a symbolic link to a model folder starts: the start line names the link, exit 0', async () => {
    const dir = await exampleCopy();
    const link = join(await folder(), 'link');
    await symlink(dir, link, 'dir');
    const ended = await start([link]).end();
    expect(ended).toEqual({
      code: 0,
      signal: null,
      stdout: '',
      stderr: startLine(link),
    });
  });
});
