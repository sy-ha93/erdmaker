import Anthropic from '@anthropic-ai/sdk';
import {
  ChatProblem,
  type Conversation,
  type ConversationOptions,
  type Stop,
} from './llm';

/** The models offered; another id can be typed. */
export const CLAUDE_MODELS = [
  'claude-opus-5-6',
  'claude-sonnet-5-6',
  'claude-haiku-5-5',
];

/** Models whose declined requests the API can hand to another model. */
const HAS_FALLBACK = /^claude-(?:fable-5|opus-5|sonnet-5-[56])/;
/** Older models that take no effort. */
const NO_EFFORT = /^claude-(?:haiku-4|sonnet-4-5)/;

const stopOf = (reason: string | null): Stop => {
  switch (reason) {
    case 'tool_use':
      return 'tools';
    case 'max_tokens':
    case 'model_context_window_exceeded':
      return 'length';
    case 'refusal':
    case 'schema_enforcement_failed':
      return 'refusal';
    default:
      return 'end';
  }
};

/** What a failed request means to the person. */
function problemOf(error: unknown): unknown {
  if (error instanceof Anthropic.APIUserAbortError) return error;
  if (error instanceof Anthropic.AuthenticationError) {
    return new ChatProblem('API 키가 맞지 않습니다. 설정에서 키를 확인하세요.');
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return new ChatProblem(`이 키로는 쓸 수 없는 요청입니다: ${error.message}`);
  }
  if (error instanceof Anthropic.NotFoundError) {
    return new ChatProblem(
      '모델을 찾지 못했습니다. 설정에서 모델 이름을 확인하세요.',
    );
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new ChatProblem('요청 한도를 넘었습니다. 잠시 뒤 다시 시도하세요.');
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new ChatProblem(
      'Claude API에 연결하지 못했습니다. 네트워크를 확인하세요.',
    );
  }
  if (error instanceof Anthropic.APIError) {
    return new ChatProblem(`Claude API 오류: ${error.message}`);
  }
  return error;
}

/** Claude over the Messages API, called from the browser with the person's own key. */
export function claudeConversation(
  { key, model }: { key: string; model: string },
  options: ConversationOptions,
): Conversation {
  const client = new Anthropic({
    apiKey: key,
    // The key is the person's own and stays in their browser.
    dangerouslyAllowBrowser: true,
    fetch: options.fetch,
  });
  // Whole tool inputs, checked by the API (no eager streaming): the screen
  // shows no input while it is written.
  const tools = options.tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
  }));
  const messages: Anthropic.Beta.BetaMessageParam[] = [];

  return {
    say(text) {
      messages.push({ role: 'user', content: text });
    },

    answer(answers) {
      messages.push({
        role: 'user',
        content: answers.map(({ id, ok, text }) => ({
          type: 'tool_result',
          tool_use_id: id,
          content: text,
          is_error: !ok,
        })),
      });
    },

    async reply({ signal, onText }) {
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: 64_000,
            system: options.system,
            tools,
            messages,
            cache_control: { type: 'ephemeral' },
            ...(!NO_EFFORT.test(model) && {
              output_config: { effort: 'medium' },
            }),
            ...(HAS_FALLBACK.test(model) && {
              betas: ['server-side-fallback-2026-07-01'],
              fallbacks: 'default',
            }),
          },
          { signal },
        );
        stream.on('text', onText);
        const message = await stream.finalMessage();
        const stop = stopOf(message.stop_reason);
        if (stop === 'refusal') return { calls: [], stop };
        // The whole content, thinking blocks too: the API checks them later.
        // Only a thinking block cut off before its signature is left out, and
        // a reply with nothing in it.
        const content = message.content.filter(
          (block) => block.type !== 'thinking' || block.signature !== '',
        );
        if (content.length > 0) messages.push({ role: 'assistant', content });
        const calls = message.content.flatMap((block) =>
          block.type === 'tool_use'
            ? [{ id: block.id, name: block.name, input: block.input }]
            : [],
        );
        return { calls, stop };
      } catch (error) {
        throw problemOf(error);
      }
    },
  };
}
