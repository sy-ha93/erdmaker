import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { FileSystemAdapter } from '@erdmaker/core';
import { createNodeFileSystem } from '@erdmaker/core/node';
import type { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';
import { describeError, oneLine } from './text.js';

// The entry module of `erdmaker-mcp` (FR-01): the one place that touches
// the process, the Node adapter and the stdio transport.

/** The usage line (FR-01). */
export const USAGE = 'Usage: erdmaker-mcp [<dir>] [--auto-apply]';

const AUTO_APPLY = '--auto-apply';

/** What the arguments say: the folder and auto-apply, or the usage line. */
export type Start =
  { ok: true; dir: string; autoApply: boolean } | { ok: false; line: string };

/**
 * `[<dir>] [--auto-apply]` in any order (FR-01). No folder is `.`; two
 * folders, two `--auto-apply`, any other argument starting with `-`, and
 * an empty argument are the usage line.
 */
export function parseArgs(argv: readonly string[]): Start {
  const dirs: string[] = [];
  let autoApply = 0;
  for (const arg of argv) {
    if (arg === AUTO_APPLY) autoApply += 1;
    else if (arg === '' || arg.startsWith('-')) {
      return { ok: false, line: USAGE };
    } else dirs.push(arg);
  }
  if (dirs.length > 1 || autoApply > 1) return { ok: false, line: USAGE };
  return { ok: true, dir: dirs[0] ?? '.', autoApply: autoApply === 1 };
}

/** What `main` uses of the world; the real ones by default. */
export interface MainDeps {
  stat(path: string): Promise<{ isDirectory(): boolean }>;
  fileSystem(dir: string): FileSystemAdapter;
  /** Serves the connection with McpServers from `factory`. */
  serve(factory: () => McpServer): Promise<void>;
  /** Writes one line on stderr. */
  writeError(line: string): void;
  exit(code: number): void;
  /** Calls `handler` with what would otherwise end the process uncaught. */
  onCrash(handler: (error: unknown) => void): void;
}

/** How long the last stderr line may take before an exit goes on without it (the CLI's wait). */
const EXIT_WAIT_MS = 1000;

/** The last stderr write, settled when it is out or failed. */
let written: Promise<void> = Promise.resolve();
let stderrGuarded = false;

const NODE: MainDeps = {
  stat,
  fileSystem: createNodeFileSystem,
  async serve(factory) {
    serveStdio(() => factory());
  },
  writeError(line) {
    if (!stderrGuarded) {
      stderrGuarded = true;
      // A closed log channel (EPIPE) must not end the server.
      process.stderr.on('error', () => undefined);
    }
    written = new Promise((done) => {
      process.stderr.write(`${line}\n`, () => done());
    });
  },
  exit(code) {
    // As the CLI: the code holds should the process end first; the exit
    // waits for the line, at most EXIT_WAIT_MS.
    process.exitCode = code;
    const timer = setTimeout(() => process.exit(code), EXIT_WAIT_MS);
    timer.unref();
    void written.then(() => process.exit(code));
  },
  onCrash(handler) {
    process.on('uncaughtException', handler);
    process.on('unhandledRejection', handler);
  },
};

/** Why `dir` cannot be served, or `undefined` when it is a folder (the CLI's rule). */
async function folderProblem(
  deps: MainDeps,
  dir: string,
): Promise<string | undefined> {
  try {
    return (await deps.stat(dir)).isDirectory()
      ? undefined
      : `Not a folder: ${dir}`;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? `Not a folder: ${dir}`
      : `Cannot read ${dir}: ${describeError(error)}`;
  }
}

/**
 * `erdmaker-mcp [<dir>] [--auto-apply]` (FR-01): a start failure is one
 * stderr line and exit 2; otherwise the start line, one server object, and
 * the stdio connection, whose factory may be called more than once. The
 * process ends with 0 when stdin closes; an unexpected error is one
 * `Unexpected error: <message>` line and exit 2.
 */
export async function main(
  argv: readonly string[],
  deps: MainDeps = NODE,
): Promise<void> {
  const writeError = (line: string) => deps.writeError(oneLine(line));
  const fail = (error: unknown) => {
    writeError(`Unexpected error: ${describeError(error)}`);
    deps.exit(2);
  };
  try {
    const start = parseArgs(argv);
    if (!start.ok) {
      writeError(start.line);
      deps.exit(2);
      return;
    }
    const problem = await folderProblem(deps, start.dir);
    if (problem !== undefined) {
      writeError(problem);
      deps.exit(2);
      return;
    }
    const dir = resolve(start.dir);
    deps.onCrash(fail);
    writeError(
      `erdmaker-mcp: serving ${dir} (auto-apply ${start.autoApply ? 'on' : 'off'})`,
    );
    const server = createServer({
      fs: deps.fileSystem(dir),
      autoApply: start.autoApply,
    });
    await deps.serve(() => server.newMcpServer());
  } catch (error) {
    fail(error);
  }
}
