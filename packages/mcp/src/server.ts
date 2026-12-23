import type { FileSystemAdapter } from '@erdmaker/core';
import {
  CLIENT_INFO_META_KEY,
  fromJsonSchema,
  McpServer,
  type jsonSchemaValidator,
} from '@modelcontextprotocol/server';
import { createCalls } from './calls.js';
import { clientAuthor } from './client-info.js';
import { instructionsFor } from './instructions.js';
import { randomHex6 } from './random.js';
import { toolInputSchemas, type ToolName } from './schemas/tools.js';

/** The options of `createServer` (FR-01). */
export interface ServerOptions {
  fs: FileSystemAdapter;
  autoApply?: boolean;
  now?: () => Date;
  random?: () => string;
}

/** A server object: the state that outlives a call, and a way to make `McpServer`s over it. */
export interface ErdmakerServer {
  /** A new `McpServer` with every tool, sharing this object's state (FR-01). */
  newMcpServer(): McpServer;
}

/** The server info (FR-01). */
export const SERVER_INFO = Object.freeze({
  name: 'erdmaker',
  version: '0.0.0',
} as const);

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
  const autoApply = options.autoApply ?? false;
  const calls = createCalls({
    fs: options.fs,
    autoApply,
    now: options.now ?? (() => new Date()),
    random: options.random ?? randomHex6,
  });

  return {
    newMcpServer() {
      const server = new McpServer(SERVER_INFO, {
        capabilities: { tools: { listChanged: false } },
        instructions: instructionsFor(autoApply),
      });
      for (const tool of calls.tools) {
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
            calls.call(tool, input, () => ({
              tool: TOOL,
              toolVersion: SERVER_INFO.version,
              ...clientAuthor(
                (
                  extra.mcpReq.envelope as Record<string, unknown> | undefined
                )?.[CLIENT_INFO_META_KEY],
                server.server.getClientVersion(),
              ),
            })),
        );
      }
      return server;
    },
  };
}
