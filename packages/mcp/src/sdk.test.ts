import {
  Client,
  InMemoryTransport as ClientInMemoryTransport,
} from '@modelcontextprotocol/client';
import {
  CLIENT_INFO_META_KEY,
  fromJsonSchema,
  InMemoryTransport,
  McpServer,
  type CallToolResult,
  type jsonSchemaValidator,
  type ServerCapabilities,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { afterEach, describe, expect, test } from 'vitest';
import { connect, type Connected } from '../testing/connect.js';

/** Lets every input through unchanged, so no Ajv is built inside the SDK. */
const passAll: jsonSchemaValidator = {
  getValidator: () => (input) => ({
    valid: true,
    data: input as never,
    errorMessage: undefined,
  }),
};

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: { type: 'string', minLength: 1, description: 'The name.' },
    kind: { enum: ['a', 'b'] },
    count: { type: 'integer' },
  },
  allOf: [
    {
      if: { properties: { kind: { const: 'a' } }, required: ['kind'] },
      then: { required: ['count'] },
    },
  ],
};

const ERROR_RESULT = {
  error: { code: 'not-found', message: 'entity "x" does not exist' },
};

interface Probe {
  server: McpServer;
  received: unknown[];
}

function probe(
  capabilities: ServerCapabilities = { tools: { listChanged: false } },
  validator: jsonSchemaValidator | undefined = passAll,
): Probe {
  const server = new McpServer(
    { name: 'erdmaker', version: '0.0.0' },
    { capabilities },
  );
  const received: unknown[] = [];
  server.registerTool(
    'echo',
    {
      description: 'Echoes what it receives.',
      inputSchema: fromJsonSchema<Record<string, unknown>>(SCHEMA, validator),
      annotations: { readOnlyHint: true },
    },
    (args): CallToolResult => {
      received.push(args);
      return {
        content: [{ type: 'text', text: 'echoed' }],
        structuredContent: { echoed: true },
      };
    },
  );
  server.registerTool(
    'fail',
    {
      description: 'Always a tool error.',
      inputSchema: fromJsonSchema<Record<string, unknown>>(
        { type: 'object' },
        passAll,
      ),
    },
    (): CallToolResult => ({
      content: [{ type: 'text', text: 'Error [not-found]: x' }],
      structuredContent: ERROR_RESULT,
      isError: true,
    }),
  );
  return { server, received };
}

describe('SDK 2.4.0', () => {
  let open: Connected[] = [];
  const link = async (
    p: Probe,
    info?: { name: string; version: string },
  ): Promise<Connected> => {
    const c = await connect(p.server, info);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('exports the names the plan uses', () => {
    expect(typeof McpServer).toBe('function');
    expect(typeof fromJsonSchema).toBe('function');
    expect(CLIENT_INFO_META_KEY).toBe('io.modelcontextprotocol/clientInfo');
    expect(typeof InMemoryTransport.createLinkedPair).toBe('function');
    expect(typeof serveStdio).toBe('function');
    expect(typeof Client).toBe('function');
    expect(typeof ClientInMemoryTransport.createLinkedPair).toBe('function');
  });

  test('tools/list returns the registered JSON Schema as given', async () => {
    const c = await link(probe());
    const { tools } = await c.client.listTools();
    const echo = tools.find((t) => t.name === 'echo');
    expect(echo?.inputSchema).toEqual(SCHEMA);
    expect(echo?.description).toBe('Echoes what it receives.');
    expect(echo?.annotations).toEqual({ readOnlyHint: true });
  });

  test('the handler receives the arguments unchanged with a pass-all validator', async () => {
    const p = probe();
    const c = await link(p);
    const result = await c.call('echo', { name: 3, zz: 1 });
    expect(result.isError).toBe(false);
    expect(p.received).toEqual([{ name: 3, zz: 1 }]);
  });

  test('the handler receives {} when the call has no arguments', async () => {
    const p = probe();
    const c = await link(p);
    await c.call('echo');
    expect(p.received).toEqual([{}]);
  });

  test('a result carries structuredContent and isError: true together', async () => {
    const c = await link(probe());
    const result = await c.call('fail', {});
    expect(result).toEqual({
      isError: true,
      structuredContent: ERROR_RESULT,
      texts: ['Error [not-found]: x'],
    });
  });

  test('tools.listChanged: false reaches the client', async () => {
    const c = await link(probe());
    expect(c.client.getServerCapabilities()?.tools).toEqual({
      listChanged: false,
    });
  });

  test('an unknown tool is a protocol error -32602', async () => {
    const c = await link(probe());
    await expect(c.call('nope', {})).rejects.toMatchObject({ code: -32602 });
  });

  test('getClientVersion() is the client info sent with initialize', async () => {
    const p = probe();
    await link(p, { name: 'some-client', version: '1.2.3' });
    expect(p.server.server.getClientVersion()).toEqual({
      name: 'some-client',
      version: '1.2.3',
    });
  });

  test('connect() sends the client info of appendix D.6 by default', async () => {
    const p = probe();
    await link(p);
    expect(p.server.server.getClientVersion()).toEqual({
      name: 'claude-code',
      version: '2.1.333',
    });
  });
});
