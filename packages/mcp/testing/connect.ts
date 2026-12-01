import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import type { McpServer } from '@modelcontextprotocol/server';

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
