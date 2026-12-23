/** Fake language model servers for the chat's tests. */

/** A request a fake server got. */
export interface LlmRequest {
  url: string;
  headers: Headers;
  body: Record<string, unknown> & { messages: Record<string, unknown>[] };
}

type Answer = Response | Error | ((signal: AbortSignal) => Promise<Response>);

/** A `fetch` that gives `answers` in turn and keeps what it was asked. */
export function fakeFetch(...answers: Answer[]): {
  fetch: typeof fetch;
  requests: LlmRequest[];
} {
  const requests: LlmRequest[] = [];
  return {
    requests,
    fetch: async (input, init) => {
      requests.push({
        url: input instanceof Request ? input.url : String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)),
      });
      const answer = answers.shift();
      if (answer === undefined) throw new Error('No answer left');
      if (answer instanceof Error) throw answer;
      return typeof answer === 'function' ? answer(init!.signal!) : answer;
    },
  };
}

/** An event stream of `text`, cut into pieces of `size` bytes (within characters too). */
export function streamed(text: string, size = 7): Response {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
  return new Response(body, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

export interface FakeCall {
  id: string;
  name: string;
  input: unknown;
}

/** A reply of an OpenAI-compatible server. */
export function compatibleReply(
  text: string,
  calls: readonly FakeCall[] = [],
  finish: string = calls.length > 0 ? 'tool_calls' : 'stop',
): string {
  const chunk = (delta: object, finish_reason: string | null = null) =>
    `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  return [
    ...[...text].map((content) => chunk({ content })),
    ...calls.flatMap(({ id, name, input }, index) => {
      const json = JSON.stringify(input);
      const half = Math.floor(json.length / 2);
      return [
        chunk({
          tool_calls: [{ index, id, function: { name, arguments: '' } }],
        }),
        ...[json.slice(0, half), json.slice(half)].map((part) =>
          chunk({ tool_calls: [{ index, function: { arguments: part } }] }),
        ),
      ];
    }),
    chunk({}, finish),
    'data: [DONE]\n\n',
  ].join('');
}

/** A reply of the Claude Messages API: a thinking block, the text, the calls. */
export function claudeReply(
  text: string,
  calls: readonly FakeCall[] = [],
  stop: string = calls.length > 0 ? 'tool_use' : 'end_turn',
): string {
  const events: Record<string, unknown>[] = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-6',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
  ];
  const blocks: [object, object][] = [
    [
      { type: 'thinking', thinking: '', signature: '' },
      { type: 'signature_delta', signature: 'signed' },
    ],
    [
      { type: 'text', text: '' },
      { type: 'text_delta', text },
    ],
    ...calls.map(({ id, name, input }): [object, object] => [
      { type: 'tool_use', id, name, input: {} },
      { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    ]),
  ];
  blocks.forEach(([content_block, delta], index) => {
    events.push(
      { type: 'content_block_start', index, content_block },
      { type: 'content_block_delta', index, delta },
      { type: 'content_block_stop', index },
    );
  });
  events.push(
    {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null },
      usage: { output_tokens: 5 },
    },
    { type: 'message_stop' },
  );
  return events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');
}
