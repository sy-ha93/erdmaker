import type { ToolboxTool } from '@erdmaker/mcp/toolbox';

/** A tool call a model asks for. */
export interface ToolCall {
  id: string;
  name: string;
  /** The input, or `undefined` when what came was not JSON. */
  input: unknown;
}

/** The answer to a tool call. */
export interface ToolAnswer {
  id: string;
  ok: boolean;
  text: string;
}

/** Why a reply ended. Tools are run only on `tools`. */
export type Stop = 'end' | 'tools' | 'length' | 'refusal';

export interface Reply {
  calls: ToolCall[];
  stop: Stop;
}

/**
 * A conversation with a language model, whose history the provider keeps in
 * its own form and only ever adds to. A reply that failed, was stopped or
 * refused leaves the history as it was.
 */
export interface Conversation {
  say(text: string): void;
  /** Answers every call of the last reply. */
  answer(answers: readonly ToolAnswer[]): void;
  reply(options: {
    signal: AbortSignal;
    onText(delta: string): void;
  }): Promise<Reply>;
}

export interface ConversationOptions {
  system: string;
  tools: readonly ToolboxTool[];
  fetch: typeof fetch;
}

/** A failure told to the person as it is. */
export class ChatProblem extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatProblem';
  }
}
