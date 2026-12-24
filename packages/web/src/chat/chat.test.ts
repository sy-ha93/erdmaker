import { afterEach, describe, expect, test } from 'vitest';
import { createMemoryKeyValueStore } from '../state/kv';
import { openApp, tearDownApps } from '../testing/app';
import { fakeHandle } from '../testing/controller';
import { createMemoryFileSystem } from '@erdmaker/core';
import {
  compatibleReply,
  fakeFetch,
  streamed,
  type FakeCall,
} from '../testing/llm';
import { createChat, MAX_REPLIES } from './chat';
import {
  CHAT_KEY,
  defaultSettings,
  isConfigured,
  parseSettings,
  settingsProblems,
  type ChatSettings,
} from './settings';

afterEach(tearDownApps);

const LOCAL: ChatSettings = {
  ...defaultSettings(),
  provider: 'compatible',
  compatible: { url: 'http://localhost:1/v1', model: 'm', key: '' },
};

const reply = (text: string, calls?: FakeCall[], finish?: string) =>
  streamed(compatibleReply(text, calls, finish), 4096);
const create = (id: string): FakeCall => ({
  id: `call-${id}`,
  name: 'create_entity',
  input: {
    id,
    name: id,
    attributes: [
      { id: 'no', name: 'no', dataType: { base: 'integer' }, primaryKey: true },
    ],
  },
});

async function start(...answers: Parameters<typeof fakeFetch>) {
  const h = await openApp();
  const { fetch, requests } = fakeFetch(...answers);
  const kv = createMemoryKeyValueStore();
  const chat = createChat({ app: h.store, kv, fetch });
  chat.getState().saveSettings(LOCAL);
  const say = async (text: string) => {
    chat.getState().setDraft(text);
    await chat.getState().send();
  };
  const idle = async () => {
    await expect
      .poll(() => chat.getState().settling || chat.getState().busy)
      .toBe(false);
    await h.settle();
  };
  return { h, chat, kv, requests, say, idle };
}

const texts = (chat: Awaited<ReturnType<typeof start>>['chat']) =>
  chat
    .getState()
    .items.map((item) =>
      item.kind === 'tool' ? `${item.name}:${item.state}` : item.text,
    );
const has = ({ h }: Awaited<ReturnType<typeof start>>, id: string): boolean =>
  h.store
    .getState()
    .loaded!.model.entities.some((entity) => entity.data.id === id);

describe('설정', () => {
  test('keys are written only when they are to be kept, and read back', async () => {
    const { chat, kv } = await start();
    const settings: ChatSettings = {
      ...LOCAL,
      claude: { model: 'claude-opus-5-6', key: 'sk-secret' },
      compatible: { ...LOCAL.compatible, key: 'secret' },
    };
    chat.getState().saveSettings(settings);
    expect(JSON.stringify(await kv.get(CHAT_KEY))).not.toContain('secret');
    expect(chat.getState().settings).toEqual(settings);
    chat.getState().saveSettings({ ...settings, keepKeys: true });
    expect(parseSettings(await kv.get(CHAT_KEY))).toEqual({
      ...settings,
      keepKeys: true,
    });
  });

  test('keys that could not be taken out of the browser are told', async () => {
    const { chat, kv } = await start();
    chat.getState().saveSettings({ ...LOCAL, keepKeys: true });
    kv.put = () => Promise.resolve(false);
    // As often as it fails: they are still there.
    for (let n = 0; n < 2; n += 1) {
      chat.getState().saveSettings({ ...LOCAL, keepKeys: false });
      await expect
        .poll(() => texts(chat).at(-1))
        .toContain('API 키를 지우지 못했습니다');
    }
  });

  test('what is not shaped as settings is the default; what is missing is named', () => {
    for (const value of [undefined, 1, null, { claude: 3, provider: 'x' }]) {
      expect(parseSettings(value)).toEqual(defaultSettings());
    }
    expect(settingsProblems(defaultSettings())).toHaveProperty('key');
    expect(
      settingsProblems({
        ...LOCAL,
        compatible: { url: 'localhost:1', model: ' ', key: '' },
      }),
    ).toMatchObject({ url: expect.any(String), model: expect.any(String) });
    expect(isConfigured(LOCAL)).toBe(true);
  });
});

describe('대화', () => {
  test('tools gather a proposal without touching the model; applying is one command that undo takes back', async () => {
    const s = await start(
      reply('만들게요', [create('memo'), { id: 'x', name: 'nope', input: {} }]),
      reply('제안했습니다'),
      reply('네'),
    );
    s.h.store.getState().select({ entity: 'order' });
    await s.say('메모 테이블을 만들어 줘');
    expect(texts(s.chat)).toEqual([
      '메모 테이블을 만들어 줘',
      '만들게요',
      'create_entity:ok',
      'nope:error',
      '제안했습니다',
    ]);
    const { proposal } = s.chat.getState();
    expect(proposal).toMatchObject({
      ok: true,
      changes: [{ change: 'added', kind: 'entity', id: 'memo' }],
    });
    expect(has(s, 'memo')).toBe(false);
    expect(
      s.h.controller.commands().filter((e) => e.kind === 'execute'),
    ).toEqual([]);
    const sent = s.requests[0]!.body.messages[1]!.content as string;
    expect(sent).toContain('"entity":"order"');
    expect(sent.endsWith('메모 테이블을 만들어 줘')).toBe(true);

    await s.chat.getState().apply();
    await s.idle();
    expect(has(s, 'memo')).toBe(true);
    expect(s.chat.getState().proposal).toBeNull();
    const ran = s.h.controller.commands().filter((e) => e.kind === 'execute');
    expect(ran).toHaveLength(1);
    await s.h.store.getState().undo();
    expect(has(s, 'memo')).toBe(false);

    await s.say('고마워');
    const last = s.requests.at(-1)!.body.messages.at(-1)!.content;
    expect(last).toContain('"sinceLastMessage":["applied"]');
  });

  test('a later turn adds to the same proposal; discarding drops it', async () => {
    const s = await start(
      reply('', [create('a1')]),
      reply('a'),
      reply('', [create('b1')]),
      reply('b'),
    );
    await s.say('a');
    await s.say('b');
    const { proposal } = s.chat.getState();
    expect(proposal?.ok && proposal.changes.map((c) => c.id)).toEqual([
      'a1',
      'b1',
    ]);
    await s.chat.getState().discard();
    expect(s.chat.getState().proposal).toBeNull();
    expect(has(s, 'a1')).toBe(false);
  });

  test('an edit by hand is seen by the tools, and a proposal it breaks cannot be applied', async () => {
    const s = await start(reply('', [create('memo')]), reply('a'));
    await s.say('a');
    await s.h.store.getState().execute({
      type: 'entity.create',
      id: 'memo',
      name: 'mine',
    });
    await s.idle();
    await expect.poll(() => s.chat.getState().proposal?.ok).toBe(false);
    const before = s.h.controller.commands().length;
    await s.chat.getState().apply();
    expect(s.h.controller.commands()).toHaveLength(before);
    await s.h.store.getState().undo();
    await expect.poll(() => s.chat.getState().proposal?.ok).toBe(true);
  });

  test('nothing is sent while a proposal is being applied, so no edit goes missing', async () => {
    const s = await start(reply('', [create('memo')]), reply('a'));
    await s.say('a');
    const applied = s.chat.getState().apply();
    await s.say('b');
    expect(s.requests).toHaveLength(2);
    expect(s.chat.getState().draft).toBe('b');
    await applied;
    await s.idle();
    expect(has(s, 'memo')).toBe(true);
  });

  test('another model in the same folder begins another conversation', async () => {
    const s = await start(reply('네'));
    await s.say('안녕');
    const { loaded } = s.h.store.getState();
    const { manifest } = loaded!.model;
    s.h.store.setState({
      loaded: {
        ...loaded!,
        model: {
          ...loaded!.model,
          manifest: {
            ...manifest!,
            data: { ...manifest!.data, id: 'other' },
          },
        },
      },
    });
    expect(texts(s.chat)).toEqual(['다른 모델을 열어 새 대화를 시작합니다.']);
  });

  test('a failure can be tried again; the message is not sent twice', async () => {
    const s = await start(new TypeError('x'), reply('네'));
    await s.say('a');
    expect(s.chat.getState().canRetry).toBe(true);
    await s.chat.getState().retry();
    expect(texts(s.chat).at(-1)).toBe('네');
    expect(s.requests[1]!.body.messages).toHaveLength(2);
    expect(s.chat.getState().canRetry).toBe(false);
  });

  test('stopping ends the wait; calls cut off by the length limit are answered, not run', async () => {
    const s = await start(
      (signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
      reply('', [create('memo')], 'length'),
      reply('네'),
    );
    const waiting = s.say('a');
    await expect.poll(() => s.requests.length).toBe(1);
    s.chat.getState().stop();
    await waiting;
    expect(s.chat.getState()).toMatchObject({ busy: false, canRetry: false });
    expect(texts(s.chat).at(-1)).toBe('멈췄습니다.');

    await s.say('b');
    expect(s.chat.getState().proposal).toBeNull();
    await s.say('c');
    expect(
      s.requests.at(-1)!.body.messages.map((message) => message.role),
    ).toEqual(['system', 'user', 'user', 'assistant', 'tool', 'user']);
  });

  test('a model that calls tools for ever is stopped', async () => {
    const s = await start(
      ...Array.from({ length: MAX_REPLIES + 1 }, () =>
        reply('', [{ id: 'l', name: 'list_entities', input: { limit: 1 } }]),
      ),
    );
    await s.say('a');
    expect(s.requests).toHaveLength(MAX_REPLIES);
    expect(s.chat.getState().busy).toBe(false);
    // 50 turns of tools: over the default 5 s on a busy computer.
  }, 30_000);

  test('another folder begins another conversation, and the old turn says nothing more', async () => {
    let answer!: (response: Response) => void;
    const s = await start(
      reply('', [create('memo')]),
      () => new Promise((resolve) => (answer = resolve)),
    );
    const waiting = s.say('a');
    await expect.poll(() => s.requests.length).toBe(2);
    const other = fakeHandle('other');
    s.h.adapters.set(
      other,
      createMemoryFileSystem({
        'model.yaml':
          'formatVersion: "0.1"\nid: o\nname: O\ntargets:\n  - dbms: mysql\n',
      }),
    );
    await s.h.openPicked(other);
    answer(reply('늦은 답'));
    await waiting;
    expect(texts(s.chat)).toEqual(['다른 모델을 열어 새 대화를 시작합니다.']);
    expect(s.chat.getState()).toMatchObject({ busy: false, proposal: null });
  });
});
