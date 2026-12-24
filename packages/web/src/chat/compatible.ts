import {
  ChatProblem,
  type Conversation,
  type ConversationOptions,
  type Stop,
  type ToolCall,
} from './llm';

// Any server with the OpenAI chat completions API: Ollama, LM Studio,
// llama.cpp, vLLM, a company gateway, OpenAI itself.

interface WireCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

type WireMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; tool_calls?: WireCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** The parts read of a streamed chunk; servers differ in the rest. */
interface Chunk {
  error?: { message?: string } | string;
  choices?: {
    finish_reason?: string | null;
    delta?: {
      content?: string | null;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
  }[];
}

/** The `data:` payloads of an event stream. */
async function* eventsOf(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split(/\r?\n/);
      rest = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (line.startsWith('data:')) yield line.slice('data:'.length).trim();
      }
      if (done) return;
    }
  } finally {
    // Left early (a failure): the server need not go on.
    void reader.cancel().catch(() => undefined);
  }
}

function parsed(text: string): unknown {
  // A call of a tool without fields may come with no arguments at all.
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A call as sent back: servers that read the arguments refuse what is not JSON. */
function sendable(call: WireCall): WireCall {
  const { name, arguments: json } = call.function;
  const readable = json.trim() !== '' && parsed(json) !== undefined;
  return { ...call, function: { name, arguments: readable ? json : '{}' } };
}

/** The message of an error answer, whatever its form. */
function errorMessage(value: unknown): string | undefined {
  const error = (value as Chunk | null | undefined)?.error;
  return typeof error === 'string' ? error : error?.message;
}

async function refused(response: Response): Promise<ChatProblem> {
  const text = await response.text().catch(() => '');
  const said = errorMessage(parsed(text)) ?? text.slice(0, 300);
  if (response.status === 401 || response.status === 403) {
    return new ChatProblem(
      `서버가 요청을 거부했습니다(${response.status}). API 키와 허용한 주소를 확인하세요. ${said}`.trim(),
    );
  }
  return new ChatProblem(
    `서버 오류(${response.status}): ${said || response.statusText}`,
  );
}

/** The address to ask under the server's, a query of its own kept. */
function completionsUrl(server: string): string {
  const url = new URL(server);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/chat/completions`;
  return url.href;
}

export function compatibleConversation(
  { url, model, key }: { url: string; model: string; key: string },
  options: ConversationOptions,
): Conversation {
  const messages: WireMessage[] = [{ role: 'system', content: options.system }];
  const tools = options.tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
  // Some servers give calls no id.
  let made = 0;

  return {
    say(text) {
      messages.push({ role: 'user', content: text });
    },

    answer(answers) {
      for (const { id, text } of answers) {
        messages.push({ role: 'tool', tool_call_id: id, content: text });
      }
    },

    async reply({ signal, onText }) {
      let response: Response;
      try {
        response = await options.fetch(completionsUrl(url), {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(key !== '' && { authorization: `Bearer ${key}` }),
          },
          body: JSON.stringify({ model, messages, tools, stream: true }),
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        throw new ChatProblem(
          `${url}에 연결하지 못했습니다. 서버가 켜져 있는지, 이 화면의 주소(${globalThis.location?.origin ?? ''})에서 오는 요청을 허용하는지(CORS. Ollama는 OLLAMA_ORIGINS) 확인하세요.`,
        );
      }
      if (!response.ok || response.body === null) throw await refused(response);

      let text = '';
      let finish: string | null = null;
      let over = false;
      const wire: WireCall[] = [];
      for await (const data of eventsOf(response.body)) {
        if (data === '[DONE]') {
          over = true;
          break;
        }
        const chunk = parsed(data) as Chunk | undefined;
        const failed = errorMessage(chunk);
        if (failed !== undefined) {
          throw new ChatProblem(`서버 오류: ${failed}`);
        }
        const choice = chunk?.choices?.[0];
        if (choice === undefined) continue;
        if (choice.delta?.content) {
          text += choice.delta.content;
          onText(choice.delta.content);
        }
        for (const part of choice.delta?.tool_calls ?? []) {
          // Without an index, a part with a name begins a call.
          const at =
            part.index ??
            (part.function?.name ? wire.length : Math.max(0, wire.length - 1));
          const call = (wire[at] ??= {
            id: part.id ?? `call_${(made += 1)}`,
            type: 'function',
            function: { name: '', arguments: '' },
          });
          call.function.name ||= part.function?.name ?? '';
          call.function.arguments += part.function?.arguments ?? '';
        }
        if (choice.finish_reason) finish = choice.finish_reason;
      }
      if (!over && finish === null) {
        throw new ChatProblem('답이 도중에 끊겼습니다.');
      }
      // Its calls get no answer, so it stays out of the history.
      if (finish === 'content_filter') return { calls: [], stop: 'refusal' };
      const calls = wire.filter(Boolean);
      if (text !== '' || calls.length > 0) {
        messages.push({
          role: 'assistant',
          content: text,
          ...(calls.length > 0 && { tool_calls: calls.map(sendable) }),
        });
      }
      let stop: Stop = 'end';
      if (finish === 'length') stop = 'length';
      // Some servers end a reply that has calls with `stop`.
      else if (calls.length > 0) stop = 'tools';
      return {
        calls: calls.map((call): ToolCall => ({
          id: call.id,
          name: call.function.name,
          input: parsed(call.function.arguments),
        })),
        stop,
      };
    },
  };
}
