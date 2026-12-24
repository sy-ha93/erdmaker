import type { Proposal } from '@erdmaker/mcp/toolbox';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { KeyValueStore } from '../state/kv';
import type { AppStore } from '../state/store';
import { refusalText } from '../view/refusal-text';
import { claudeConversation } from './claude';
import { compatibleConversation } from './compatible';
import {
  ChatProblem,
  type Conversation,
  type ToolAnswer,
  type ToolCall,
} from './llm';
import { messageText, SYSTEM, type ProposalEvent } from './prompt';
import {
  CHAT_KEY,
  defaultSettings,
  isConfigured,
  parseSettings,
  rememberSettings,
  type ChatSettings,
} from './settings';
import { createWorkspace, type Workspace } from './workspace';

/** One entry of the chat as shown. */
export type ChatItem =
  | { id: number; kind: 'user' | 'assistant'; text: string }
  | {
      id: number;
      kind: 'tool';
      name: string;
      input: unknown;
      state: 'running' | 'ok' | 'error';
      /** What the tool answered, when it failed. */
      error?: string;
    }
  | { id: number; kind: 'note'; tone: 'info' | 'error'; text: string };

/** An item before it gets its number. */
type NewItem = ChatItem extends infer Item
  ? Item extends ChatItem
    ? Omit<Item, 'id'>
    : never
  : never;

export interface ChatState {
  settings: ChatSettings;
  /** The settings form is open though the settings are complete. */
  settingsOpen: boolean;
  items: ChatItem[];
  /** The text being written. */
  draft: string;
  busy: boolean;
  /** The last turn failed and can be tried again. */
  canRetry: boolean;
  proposal: Proposal | null;
  /** The proposal is being applied, or checked against a changed model. */
  settling: boolean;

  setDraft(draft: string): void;
  openSettings(open: boolean): void;
  /** Takes new settings and starts a new conversation. */
  saveSettings(settings: ChatSettings): void;
  /** Sends the draft. */
  send(): Promise<void>;
  /** Asks again after a failure. */
  retry(): Promise<void>;
  stop(): void;
  /** Forgets the conversation; the proposal stays. */
  startOver(): void;
  /**
   * Runs the proposal on the model as one command. Call it within the
   * user's action: a write permission to ask leaves before any await.
   */
  apply(): Promise<void>;
  discard(): Promise<void>;
}

export type ChatStore = StoreApi<ChatState>;

/** How many replies one message may take: a model that never ends is stopped. */
export const MAX_REPLIES = 50;

const STOPPED = '멈췄습니다.';
const NOT_RUN = 'Not run: the reply was cut off.';

export interface ChatDeps {
  app: AppStore;
  kv: KeyValueStore;
  fetch: typeof fetch;
}

export function createChat({ app, kv, fetch }: ChatDeps): ChatStore {
  const model = () => app.getState().loaded?.model;
  let workspace: Workspace = createWorkspace(model);
  let conversation: Conversation | null = null;
  let events: ProposalEvent[] = [];
  /** The turn under way; another one, or none, is told apart by it. */
  let turn: AbortController | null = null;
  /** The proposal is being applied or discarded. */
  let deciding = false;
  let nextId = 1;
  /** Settings chosen before the remembered ones were read win. */
  let chosen = false;
  /** Keys may be in the browser's store. */
  let keysKept = false;

  const store: ChatStore = createStore<ChatState>()((set, get) => {
    const add = (item: NewItem): number => {
      const id = nextId;
      nextId += 1;
      set({ items: [...get().items, { ...item, id } as ChatItem] });
      return id;
    };
    const change = (id: number, change: (item: ChatItem) => ChatItem) =>
      set({
        items: get().items.map((item) =>
          item.id === id ? change(item) : item,
        ),
      });

    function open(): Conversation {
      const { settings } = get();
      const options = { system: SYSTEM, tools: workspace.tools, fetch };
      return settings.provider === 'claude'
        ? claudeConversation(settings.claude, options)
        : compatibleConversation(settings.compatible, options);
    }

    async function runTool(
      call: ToolCall,
      signal: AbortSignal,
    ): Promise<ToolAnswer> {
      if (signal.aborted) {
        return { id: call.id, ok: false, text: 'Stopped by the person.' };
      }
      const item = add({
        kind: 'tool',
        name: call.name,
        input: call.input,
        state: 'running',
      });
      const result =
        call.input === undefined
          ? { ok: false, text: 'invalid-input: the arguments are not JSON' }
          : await workspace.call(call.name, call.input);
      change(item, (now) =>
        now.kind === 'tool'
          ? {
              ...now,
              state: result.ok ? 'ok' : 'error',
              ...(!result.ok && { error: result.text }),
            }
          : now,
      );
      return { id: call.id, ...result };
    }

    /** Replies and tools in turn until the model has nothing more to run. */
    async function converse(talk: Conversation, signal: AbortSignal) {
      for (let n = 0; n < MAX_REPLIES; n += 1) {
        let shown: number | null = null;
        const { calls, stop } = await talk.reply({
          signal,
          onText(delta) {
            if (signal.aborted) return;
            if (shown === null) {
              shown = add({ kind: 'assistant', text: delta });
            } else {
              change(shown, (item) =>
                item.kind === 'assistant'
                  ? { ...item, text: item.text + delta }
                  : item,
              );
            }
          },
        });
        if (stop === 'refusal') {
          add({
            kind: 'note',
            tone: 'error',
            text: '모델이 답을 거부했습니다. 다르게 묻거나 새 대화를 시작하세요.',
          });
          return;
        }
        const answers: ToolAnswer[] = [];
        for (const call of calls) {
          answers.push(
            stop === 'tools'
              ? await runTool(call, signal)
              : { id: call.id, ok: false, text: NOT_RUN },
          );
        }
        // Every call gets its answer, or the next request is refused.
        if (answers.length > 0) talk.answer(answers);
        if (signal.aborted) return;
        if (stop === 'length') {
          add({
            kind: 'note',
            tone: 'error',
            text: '답이 길이 한도에서 잘렸습니다. 나눠서 요청하거나 새 대화를 시작하세요.',
          });
        }
        if (stop !== 'tools') return;
        await refresh(signal);
      }
      add({
        kind: 'note',
        tone: 'info',
        text: `도구를 ${MAX_REPLIES}번 이어 불러 멈췄습니다. 계속하려면 "계속"이라고 보내세요.`,
      });
    }

    async function run(): Promise<void> {
      const own = new AbortController();
      turn = own;
      set({ busy: true, canRetry: false });
      try {
        await converse((conversation ??= open()), own.signal);
      } catch (error) {
        if (!own.signal.aborted) {
          add({
            kind: 'note',
            tone: 'error',
            text:
              error instanceof ChatProblem
                ? error.message
                : `답을 받지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
          });
          set({ canRetry: true });
        }
      }
      // Another conversation began meanwhile: this turn is nobody's.
      if (turn !== own) return;
      turn = null;
      if (own.signal.aborted) {
        add({ kind: 'note', tone: 'info', text: STOPPED });
      }
      try {
        await refresh();
      } finally {
        if (turn === null) set({ busy: false });
      }
    }

    /** Looks at the proposal again, on the model as it is now. */
    async function refresh(signal?: AbortSignal): Promise<void> {
      if (deciding) return;
      const own = workspace;
      const proposal = await own.proposal();
      if (own !== workspace || deciding || signal?.aborted) return;
      set({ proposal });
    }

    /** Drops the turn under way and what the conversation holds. */
    function forget(): void {
      turn?.abort();
      turn = null;
      conversation = null;
      events = [];
      set({ items: [], busy: false, canRetry: false });
    }

    // Another model or folder: its own conversation and proposal.
    let place = placeOf();
    let id = idOf();
    let seen = model();
    app.subscribe(() => {
      const next = placeOf();
      const nextId = idOf();
      // One folder may hold another model than before (another Git branch).
      const other = id !== undefined && nextId !== undefined && nextId !== id;
      if (nextId !== undefined || next !== place) id = nextId;
      if (next !== place || other) {
        place = next;
        seen = model();
        const had = get().items.length > 0 || get().proposal !== null;
        workspace = createWorkspace(model);
        forget();
        set({ proposal: null, settling: false });
        if (had) {
          add({
            kind: 'note',
            tone: 'info',
            text: '다른 모델을 열어 새 대화를 시작합니다.',
          });
        }
        return;
      }
      const now = model();
      if (now === seen) return;
      seen = now;
      if (get().proposal === null || deciding || now === undefined) return;
      const own = workspace;
      set({ settling: true });
      void refresh().finally(() => {
        if (own === workspace && !deciding) set({ settling: false });
      });
    });

    void kv
      .get(CHAT_KEY)
      .then((value) => {
        const remembered = parseSettings(value);
        keysKept ||= remembered.keepKeys;
        if (!chosen) set({ settings: remembered });
      })
      // Nothing remembered can be read: the defaults stay.
      .catch(() => undefined);

    return {
      settings: defaultSettings(),
      settingsOpen: false,
      items: [],
      draft: '',
      busy: false,
      canRetry: false,
      proposal: null,
      settling: false,

      setDraft: (draft) => set({ draft }),
      openSettings: (settingsOpen) => set({ settingsOpen }),

      saveSettings(settings) {
        chosen = true;
        forget();
        set({ settings, settingsOpen: false });
        void refresh();
        const keysWere = keysKept;
        keysKept = settings.keepKeys;
        void rememberSettings(kv, settings).then((kept) => {
          if (kept) return;
          add({
            kind: 'note',
            tone: 'error',
            text:
              keysWere && !settings.keepKeys
                ? '저장해 둔 API 키를 지우지 못했습니다. 설정을 열어 다시 저장하거나, 브라우저 설정에서 이 사이트의 데이터를 지우세요.'
                : '설정을 이 브라우저에 저장하지 못했습니다. 이 창에서는 그대로 씁니다.',
          });
        });
      },

      async send() {
        const { draft, busy, settling, settings } = get();
        const text = draft.trim();
        // An edit added while the proposal is applied would go with it.
        if (text === '' || busy || settling) return;
        if (!isConfigured(settings)) return;
        if (model() === undefined) return;
        conversation ??= open();
        conversation.say(
          messageText(text, app.getState(), {
            pending: get().proposal !== null,
            events,
          }),
        );
        events = [];
        set({ draft: '' });
        add({ kind: 'user', text });
        await run();
      },

      async retry() {
        if (get().busy || get().settling || !get().canRetry) return;
        await run();
      },

      stop: () => turn?.abort(),
      startOver() {
        forget();
        // A tool that was running may still have added to the proposal.
        void refresh();
      },

      async apply() {
        const { proposal, busy, settling } = get();
        if (busy || settling || !proposal?.ok) return;
        const own = workspace;
        deciding = true;
        set({ settling: true });
        try {
          const result = await app
            .getState()
            .execute({ type: 'batch', commands: proposal.commands });
          if (own !== workspace) return;
          if (!result.ok) {
            add({
              kind: 'note',
              tone: 'error',
              text: `적용하지 못했습니다: ${refusalText(result.message)}`,
            });
            return;
          }
          await own.discard();
          if (own !== workspace) return;
          events.push('applied');
          set({ proposal: null });
          add({
            kind: 'note',
            tone: 'info',
            text: '제안을 적용했습니다. 실행 취소로 한 번에 되돌릴 수 있습니다.',
          });
        } finally {
          deciding = false;
          if (own === workspace) {
            await refresh();
            set({ settling: false });
          }
        }
      },

      async discard() {
        const { proposal, busy, settling } = get();
        if (busy || settling || proposal === null) return;
        const own = workspace;
        deciding = true;
        set({ settling: true });
        try {
          await own.discard();
          if (own !== workspace) return;
          events.push('discarded');
          set({ proposal: null });
          add({ kind: 'note', tone: 'info', text: '제안을 버렸습니다.' });
        } finally {
          deciding = false;
          if (own === workspace) set({ settling: false });
        }
      },
    };
  });

  /** `undefined` while its `model.yaml` cannot be read. */
  function idOf(): string | undefined {
    return model()?.manifest?.data.id;
  }

  function placeOf(): string {
    const { generation, model: dir } = app.getState();
    return `${generation.folder}:${dir ?? ''}`;
  }

  return store;
}
