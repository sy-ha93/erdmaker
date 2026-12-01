import type { FileSystemAdapter } from '@erdmaker/core';
import {
  CLIENT_INFO_META_KEY,
  fromJsonSchema,
  McpServer,
  type CallToolResult,
  type jsonSchemaValidator,
} from '@modelcontextprotocol/server';
import { guardAdapter, type ChangesetAuthor } from './changeset/index.js';
import { clientAuthor } from './client-info.js';
import { errorResult, ToolFailure, type ToolErrorBody } from './errors.js';
import { placeless } from './model.js';
import { inputProblem } from './input.js';
import { instructionsFor } from './instructions.js';
import { createQueue } from './queue.js';
import { randomHex6 } from './random.js';
import { toolInputSchemas, type ToolName } from './schemas/tools.js';
import { describeError, oneLine } from './text.js';
import {
  APPLY,
  editAnnotations,
  READ_ONLY,
  type ToolContext,
  type ToolDefinition,
} from './tools/define.js';
import { DESCRIPTIONS } from './tools/descriptions.js';
import { applyTool } from './tools/apply.js';
import { editTools } from './tools/edit.js';
import { readTools } from './tools/read.js';

/** The options of `createServer` (FR-01). */
export interface ServerOptions {
  fs: FileSystemAdapter;
  autoApply?: boolean;
  now?: () => Date;
  random?: () => string;
}

/** A server object: the state that outlives a call, and a way to make `McpServer`s over it. */
export interface ErdmakerServer {
  /** A new `McpServer` with the thirteen tools, sharing this object's state (FR-01). */
  newMcpServer(): McpServer;
}

/** The server info (FR-01). */
export const SERVER_INFO = Object.freeze({
  name: 'erdmaker',
  version: '0.0.0',
} as const);

/** The message of a thrown value that cannot be looked at (FR-11). */
const UNKNOWN = 'unknown error';

/** The `tool` of the `author` of a changeset the server makes (FR-03). */
const TOOL = 'erdmaker-mcp';

/** Lets every input through as it is: the handler checks it (decision 3). */
const PASS_ALL: jsonSchemaValidator = {
  getValidator: () => (input) => ({
    valid: true,
    data: input as never,
    errorMessage: undefined,
  }),
};

/** A tool whose handler a later phase of the plan brings. */
const notYet = (
  name: ToolName,
  annotations: ToolDefinition['annotations'],
): ToolDefinition => ({
  name,
  description: DESCRIPTIONS[name],
  annotations,
  run() {
    return Promise.reject(new Error('not implemented'));
  },
});

/** The thirteen tools in the order of appendix A. */
function definitions(autoApply: boolean): ToolDefinition[] {
  const edit = editAnnotations(autoApply);
  return [
    ...readTools,
    ...editTools.map((tool) => ({ ...tool, annotations: edit })),
    { ...applyTool, annotations: APPLY },
    notYet('validate_model', READ_ONLY),
    notYet('check_naming', READ_ONLY),
    notYet('generate_ddl', READ_ONLY),
  ];
}

/**
 * The schema `tools/list` gives for `tool`. It is the one the handler
 * checks against (`checkInput`); kept apart so the listed one alone could
 * lose keywords a client does not take (spec chapter 7).
 */
const listedSchema = (tool: ToolName) => toolInputSchemas()[tool];

/**
 * A server object over `options.fs` (FR-01). The open changesets and the
 * queue are made here, once: every `McpServer` of this object shares them.
 */
export function createServer(options: ServerOptions): ErdmakerServer {
  const fs = guardAdapter(options.fs);
  const queue = createQueue();
  const autoApply = options.autoApply ?? false;
  const tools = definitions(autoApply);
  const base = {
    fs,
    autoApply,
    now: options.now ?? (() => new Date()),
    random: options.random ?? randomHex6,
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
    newMcpServer() {
      const server = new McpServer(SERVER_INFO, {
        capabilities: { tools: { listChanged: false } },
        instructions: instructionsFor(autoApply),
      });
      for (const tool of tools) {
        server.registerTool(
          tool.name,
          {
            description: tool.description,
            inputSchema: fromJsonSchema<Record<string, unknown>>(
              listedSchema(tool.name),
              PASS_ALL,
            ),
            annotations: tool.annotations,
          },
          (input, extra) =>
            queue(() =>
              handle(tool, input, () => ({
                tool: TOOL,
                toolVersion: SERVER_INFO.version,
                ...clientAuthor(
                  (
                    extra.mcpReq.envelope as Record<string, unknown> | undefined
                  )?.[CLIENT_INFO_META_KEY],
                  server.server.getClientVersion(),
                ),
              })),
            ),
        );
      }
      return server;
    },
  };
}
