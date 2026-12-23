import { describe, expect, test } from 'vitest';
import {
  claudeReply,
  compatibleReply,
  fakeFetch,
  streamed,
} from '../testing/llm';
import { claudeConversation } from './claude';
import { compatibleConversation } from './compatible';
import type { Conversation } from './llm';

const tools = [
  {
    name: 'get_entity' as const,
    description: 'Gives an entity.',
    inputSchema: { type: 'object', properties: {} },
  },
];
const call = { id: 'c1', name: 'get_entity', input: { entity: '주문' } };

async function ask(talk: Conversation, signal = new AbortController().signal) {
  let text = '';
  const reply = await talk.reply({
    signal,
    onText: (delta) => {
      text += delta;
    },
  });
  return { ...reply, text };
}

describe('Claude', () => {
  const claude = (fetch: typeof globalThis.fetch, model = 'claude-opus-5-6') =>
    claudeConversation(
      { key: 'sk-test', model },
      { system: 'S', tools, fetch },
    );

  test('streams the text, gives the calls, and sends the whole reply back with the answers', async () => {
    const { fetch, requests } = fakeFetch(
      streamed(claudeReply('안녕', [call])),
      streamed(claudeReply('끝')),
    );
    const talk = claude(fetch);
    talk.say('주문을 보여 줘');
    expect(await ask(talk)).toEqual({
      text: '안녕',
      stop: 'tools',
      calls: [call],
    });
    talk.answer([{ id: 'c1', ok: false, text: 'not-found: x' }]);
    expect(await ask(talk)).toMatchObject({ text: '끝', stop: 'end' });

    const [first, second] = requests;
    expect(first!.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(first!.headers.get('authorization')).toBe('Bearer sk-test');
    expect(first!.body).toMatchObject({
      model: 'claude-opus-5-6',
      stream: true,
      system: 'S',
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      messages: [{ role: 'user', content: '주문을 보여 줘' }],
    });
    expect(second!.body.messages.slice(1)).toMatchObject([
      {
        role: 'assistant',
        content: [
          { type: 'thinking', signature: 'signed' },
          { type: 'text', text: '안녕' },
          { type: 'tool_use', id: 'c1', input: { entity: '주문' } },
        ],
      },
      {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'c1', is_error: true }],
      },
    ]);
  });

  test('a Haiku request has no fallbacks; a refusal is left out of the history', async () => {
    const { fetch, requests } = fakeFetch(
      streamed(claudeReply('싫', [call], 'refusal')),
      streamed(claudeReply('네')),
    );
    const talk = claude(fetch, 'claude-haiku-5-5');
    talk.say('a');
    expect(await ask(talk)).toMatchObject({ stop: 'refusal', calls: [] });
    talk.say('b');
    await ask(talk);
    expect(requests[0]!.body).not.toHaveProperty('fallbacks');
    expect(requests[1]!.body.messages.map((item) => item.role)).toEqual([
      'user',
      'user',
    ]);
  });

  test('a thinking block cut off before its signature is not sent back, nor an empty reply', async () => {
    const cut = claudeReply('', [], 'max_tokens')
      .split('\n\n')
      .filter((event) => !/signature_delta|"index":1/.test(event))
      .join('\n\n');
    const { fetch, requests } = fakeFetch(
      streamed(cut),
      streamed(claudeReply('네')),
    );
    const talk = claude(fetch);
    talk.say('a');
    expect(await ask(talk)).toMatchObject({ stop: 'length', calls: [] });
    talk.say('b');
    await ask(talk);
    expect(requests[1]!.body.messages.map((item) => item.role)).toEqual([
      'user',
      'user',
    ]);
  });

  test.each([
    [401, 'API 키가 맞지 않습니다'],
    [404, '모델을 찾지 못했습니다'],
    [400, 'too long'],
  ])('status %i says what to do', async (status, text) => {
    const { fetch } = fakeFetch(
      Response.json(
        { type: 'error', error: { type: 'x', message: 'too long' } },
        { status },
      ),
    );
    const talk = claude(fetch);
    talk.say('a');
    await expect(ask(talk)).rejects.toThrow(text);
  });
});

describe('OpenAI 호환 서버', () => {
  const local = (fetch: typeof globalThis.fetch, key = '') =>
    compatibleConversation(
      { url: 'http://localhost:11434/v1/', model: 'qwen', key },
      { system: 'S', tools, fetch },
    );

  test('streams the text, joins the pieces of a call, and answers it by id', async () => {
    const { fetch, requests } = fakeFetch(
      streamed(compatibleReply('안녕', [call])),
      streamed(compatibleReply('끝')),
    );
    const talk = local(fetch);
    talk.say('주문');
    expect(await ask(talk)).toEqual({
      text: '안녕',
      stop: 'tools',
      calls: [call],
    });
    talk.answer([{ id: 'c1', ok: true, text: '{}' }]);
    expect(await ask(talk)).toMatchObject({ text: '끝', stop: 'end' });
    expect(requests[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(requests[0]!.headers.has('authorization')).toBe(false);
    expect(requests[1]!.body.messages).toEqual([
      { role: 'system', content: 'S' },
      { role: 'user', content: '주문' },
      {
        role: 'assistant',
        content: '안녕',
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: {
              name: 'get_entity',
              arguments: JSON.stringify(call.input),
            },
          },
        ],
      },
      { role: 'tool', tool_call_id: 'c1', content: '{}' },
    ]);
  });

  test('calls without index or id, ended with `stop`; arguments that are no JSON', async () => {
    const parts = [
      { function: { name: 'a', arguments: '{"x":1}' } },
      { function: { name: 'b', arguments: '{"x":' } },
      { function: { name: 'c' } },
    ];
    const { fetch } = fakeFetch(
      streamed(
        parts
          .map(
            (part) =>
              `data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [part] } }] })}\n`,
          )
          .join('') + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}',
      ),
    );
    const talk = local(fetch, 'k');
    talk.say('a');
    const { calls, stop } = await ask(talk);
    expect(stop).toBe('tools');
    expect(calls.map(({ name, input }) => [name, input])).toEqual([
      ['a', { x: 1 }],
      ['b', undefined],
      ['c', {}],
    ]);
    expect(new Set(calls.map(({ id }) => id)).size).toBe(3);
  });

  test('a filtered reply stays out of the history; arguments that are no JSON go back as {}', async () => {
    const { fetch, requests } = fakeFetch(
      streamed(compatibleReply('', [call], 'content_filter')),
      streamed(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c2","function":{"name":"a","arguments":"{\\"x\\":"}}]},"finish_reason":"length"}]}\n\n',
      ),
      streamed(compatibleReply('네')),
    );
    const talk = local(fetch);
    talk.say('a');
    expect(await ask(talk)).toMatchObject({ stop: 'refusal', calls: [] });
    const cut = await ask(talk);
    expect(cut).toMatchObject({ stop: 'length', calls: [{ id: 'c2' }] });
    expect(cut.calls[0]!.input).toBeUndefined();
    talk.answer([{ id: 'c2', ok: false, text: 'x' }]);
    await ask(talk);
    expect(requests[1]!.body.messages).toHaveLength(2);
    expect(requests[2]!.body.messages.slice(2)).toMatchObject([
      { tool_calls: [{ function: { name: 'a', arguments: '{}' } }] },
      { role: 'tool' },
    ]);
  });

  test('no server, a refused request, an error in the stream, a stream cut short', async () => {
    const { fetch, requests } = fakeFetch(
      new TypeError('Failed to fetch'),
      Response.json({ error: { message: 'model not found' } }, { status: 404 }),
      new Response('nope', { status: 401 }),
      streamed('data: {"error":"out of memory"}\n\n'),
      streamed('data: {"choices":[{"delta":{"content":"반"}}]}\n\n'),
      streamed(compatibleReply('네')),
    );
    const talk = local(fetch, 'k');
    talk.say('a');
    await expect(ask(talk)).rejects.toThrow('OLLAMA_ORIGINS');
    await expect(ask(talk)).rejects.toThrow('model not found');
    await expect(ask(talk)).rejects.toThrow('401');
    await expect(ask(talk)).rejects.toThrow('out of memory');
    await expect(ask(talk)).rejects.toThrow('끊겼습니다');
    // The failures left nothing in the history.
    await ask(talk);
    expect(requests.at(-1)!.body.messages).toHaveLength(2);
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer k');
  });
});
