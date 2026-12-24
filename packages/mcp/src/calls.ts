import type { FileSystemAdapter } from '@erdmaker/core';
import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  guardAdapter,
  SaveRefused,
  type ChangesetAuthor,
} from './changeset/index.js';
import { errorResult, ToolFailure, type ToolErrorBody } from './errors.js';
import { inputProblem } from './input.js';
import { placeless } from './model.js';
import { createQueue } from './queue.js';
import { describeError, oneLine } from './text.js';
import { applyTool } from './tools/apply.js';
import { checkTools } from './tools/check.js';
import {
  APPLY,
  editAnnotations,
  type ToolContext,
  type ToolDefinition,
} from './tools/define.js';
import { editTools } from './tools/edit.js';
import { readTools } from './tools/read.js';

// The tools and their calls, apart from the MCP protocol: the stdio server
// (`server.ts`) and the web app's chat (`toolbox.ts`) both stand on it.

/** The message of a thrown value that cannot be looked at (FR-11). */
const UNKNOWN = 'unknown error';

/** The tools in the order of appendix A. */
function definitions(autoApply: boolean): ToolDefinition[] {
  const edit = editAnnotations(autoApply);
  return [
    ...readTools,
    ...editTools.map((tool) => ({ ...tool, annotations: edit })),
    { ...applyTool, annotations: APPLY },
    ...checkTools,
  ];
}

export interface CallsOptions {
  fs: FileSystemAdapter;
  autoApply: boolean;
  now: () => Date;
  random: () => string;
}

export interface Calls {
  readonly tools: readonly ToolDefinition[];
  /** What the tools work with: the adapter and the open changesets. */
  readonly context: Omit<ToolContext, 'author'>;
  /** One call, after those before it. Never rejects: a failure is a tool error. */
  call(
    tool: ToolDefinition,
    /** A function is asked when the call's turn comes. */
    input: Record<string, unknown> | (() => Record<string, unknown>),
    author: () => ChangesetAuthor,
  ): Promise<CallToolResult>;
  /** Runs `task` in the calls' queue. */
  alone<T>(task: () => Promise<T>): Promise<T>;
}

/** The tools over one adapter, their open changesets and their queue. */
export function createCalls(options: CallsOptions): Calls {
  const { autoApply, now, random } = options;
  const fs = guardAdapter(options.fs);
  const queue = createQueue();
  const base = {
    fs,
    autoApply,
    now,
    random,
    openChangesets: new Map<string, string>(),
  };

  /**
   * The tool error of what a handler threw (FR-11, plan 2.24): a
   * `ToolFailure` as it is, an adapter's refusal `io`, anything else
   * `internal` with one line on stderr. Never throws: a value that cannot
   * even be looked at is `internal` with `unknown error`.
   */
  function failure(
    tool: ToolDefinition,
    input: Record<string, unknown>,
    error: unknown,
  ): CallToolResult {
    let body: ToolErrorBody;
    try {
      if (error instanceof ToolFailure) {
        body = error.body;
      } else if (error instanceof SaveRefused) {
        // FR-11: the files as they are refused the save, not a fault of the server.
        body = { code: 'io', message: describeError(error) };
      } else {
        const message = describeError(error);
        body = fs.rejectedByAdapter(error)
          ? { code: 'io', message }
          : { code: 'internal', message };
      }
      // Appendix B: a call given a changeset gives issues without places.
      if (input.changeset !== undefined && body.issues !== undefined) {
        body = { ...body, issues: body.issues.map(placeless) };
      }
    } catch {
      body = { code: 'internal', message: UNKNOWN };
    }
    if (body.code === 'internal') {
      console.error(
        oneLine(`Unexpected error in ${tool.name}: ${body.message}`),
      );
    }
    return errorResult(body);
  }

  /** One call: input checks before any file, then the tool, its failures as tool errors. */
  async function handle(
    tool: ToolDefinition,
    input: Record<string, unknown>,
    author: () => ChangesetAuthor,
  ): Promise<CallToolResult> {
    try {
      fs.startCall();
      const problem = inputProblem(tool.name, input);
      if (problem !== undefined) {
        return errorResult({ code: 'invalid-input', message: problem });
      }
      const ctx: ToolContext = { ...base, author };
      return await tool.run(input, ctx);
    } catch (error) {
      return failure(tool, input, error);
    }
  }

  return {
    tools: definitions(autoApply),
    context: base,
    call: (tool, input, author) =>
      queue(() =>
        handle(tool, typeof input === 'function' ? input() : input, author),
      ),
    alone: queue,
  };
}
