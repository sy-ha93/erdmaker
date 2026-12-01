import type { FileSystemAdapter } from '@erdmaker/core';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import type { McpServer } from '@modelcontextprotocol/server';
import { createServer, type ServerOptions } from '../src/index.js';
import { memoryFs, type Files } from './files.js';

/** What a test looks at in one `tools/call` result. */
export interface Called {
  isError: boolean;
  structuredContent: unknown;
  texts: string[];
}

/** A client linked to a server over the in-memory transport. */
export interface Connected {
  client: Client;
  /** Calls a tool; without `args` the request carries no `arguments`. */
  call(name: string, args?: unknown): Promise<Called>;
  close(): Promise<void>;
}

/** The client info of appendix D.6, which the bytes of its changeset hold. */
export const DEFAULT_CLIENT_INFO = { name: 'claude-code', version: '2.1.333' };

/** Links `server` to a new SDK client and runs `initialize`. */
export async function connect(
  server: McpServer,
  info: { name: string; version: string } = DEFAULT_CLIENT_INFO,
): Promise<Connected> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client(info);
  await client.connect(clientSide);
  return {
    client,
    async call(name, args) {
      const params =
        args === undefined
          ? { name }
          : { name, arguments: args as Record<string, unknown> };
      const result = await client.callTool(params);
      const texts: string[] = [];
      for (const item of result.content ?? []) {
        if (item.type === 'text') texts.push(item.text);
      }
      return {
        isError: result.isError === true,
        structuredContent: result.structuredContent,
        texts,
      };
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}

/** The time and the random value of appendix D, fixed for every test. */
export const FIXED = {
  now: () => new Date('2026-12-01T09:30:12Z'),
  random: () => '3f9a1c',
};

/** A connection to a new server object's `McpServer`, with the adapter it was given. */
export interface Served<
  F extends FileSystemAdapter = FileSystemAdapter,
> extends Connected {
  fs: F;
}

/**
 * `createServer` over `source` (files go to a memory adapter of the built
 * core) with the fixed time and random value, its `newMcpServer()` linked
 * to a new client.
 */
export async function serve<F extends FileSystemAdapter = FileSystemAdapter>(
  source: F | Readonly<Files>,
  options: Omit<ServerOptions, 'fs'> = {},
  info?: { name: string; version: string },
): Promise<Served<F>> {
  const fs = (
    typeof (source as F).readText === 'function'
      ? source
      : memoryFs(source as Files)
  ) as F;
  const server = createServer({ ...FIXED, ...options, fs });
  return { ...(await connect(server.newMcpServer(), info)), fs };
}
