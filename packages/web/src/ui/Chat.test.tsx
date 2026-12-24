import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { createChat } from '../chat/chat';
import { createMemoryKeyValueStore } from '../state/kv';
import { openApp, renderWith, tearDownApps } from '../testing/app';
import { compatibleReply, fakeFetch, streamed } from '../testing/llm';
import { ChatContext } from './chat-context';
import { ChatTab } from './right/ChatTab';

afterEach(tearDownApps);

async function shown(...answers: Parameters<typeof fakeFetch>) {
  const h = await openApp();
  const { fetch, requests } = fakeFetch(...answers);
  const chat = createChat({
    app: h.store,
    kv: createMemoryKeyValueStore(),
    fetch,
  });
  renderWith(
    h,
    <ChatContext value={chat}>
      <ChatTab />
    </ChatContext>,
  );
  return { h, chat, requests };
}

const type = (id: string, value: string) =>
  fireEvent.change(screen.getByTestId(id), { target: { value } });

function useLocal() {
  fireEvent.click(screen.getByTestId('chat-provider-compatible'));
  type('chat-field-model', 'm');
  fireEvent.click(screen.getByTestId('chat-settings-save'));
}

describe('AI 탭', () => {
  test('the settings come first; what is missing is said at its field; the key is hidden', async () => {
    await shown();
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(screen.getByTestId('chat-error-key').textContent).toContain(
      'API 키',
    );
    const key = screen.getByTestId('chat-field-key');
    expect(key.getAttribute('type')).toBe('password');
    expect(key.getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByTestId('chat-settings-cancel')).toBeNull();

    fireEvent.click(screen.getByTestId('chat-provider-compatible'));
    type('chat-field-url', 'localhost');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(screen.getByTestId('chat-error-url')).toBeTruthy();
    type('chat-field-url', 'http://localhost:1234/v1');
    type('chat-field-model', 'm');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(screen.getByTestId('chat-empty')).toBeTruthy();
  });

  test('a key is not sent on to another server', async () => {
    const { chat } = await shown();
    fireEvent.click(screen.getByTestId('chat-provider-compatible'));
    type('chat-field-url', 'https://one.example/v1');
    type('chat-field-model', 'm');
    type('chat-field-key', 'secret');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    act(() => chat.getState().openSettings(true));
    type('chat-field-url', 'https://two.example/v1');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(screen.getByTestId('chat-error-key').textContent).toContain(
      '서버가 바뀌어',
    );
    expect(chat.getState().settings.compatible.url).toContain('one');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(chat.getState().settings.compatible).toMatchObject({
      url: 'https://two.example/v1',
      key: '',
    });
  });

  test('nor when the form turned to Claude before it was saved', async () => {
    const { chat } = await shown();
    fireEvent.click(screen.getByTestId('chat-provider-compatible'));
    type('chat-field-url', 'https://one.example/v1');
    type('chat-field-model', 'm');
    type('chat-field-key', 'secret');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    act(() => chat.getState().openSettings(true));
    type('chat-field-url', 'https://two.example/v1');
    fireEvent.click(screen.getByTestId('chat-provider-claude'));
    type('chat-field-key', 'sk-other');
    fireEvent.click(screen.getByTestId('chat-settings-save'));
    expect(chat.getState().settings).toMatchObject({
      provider: 'claude',
      compatible: { url: 'https://two.example/v1', key: '' },
    });
  });

  test('Enter sends, but not with Shift, while composing Korean, or when empty', async () => {
    const { requests } = await shown(streamed(compatibleReply('**네**')));
    useLocal();
    const input = screen.getByTestId('chat-input');
    fireEvent.keyDown(input, { key: 'Enter' });
    type('chat-input', '안녕');
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(requests).toHaveLength(0);
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() =>
      // As plain text: nothing the model writes is markup.
      expect(screen.getByTestId('chat-assistant').textContent).toBe(
        'AI: **네**',
      ),
    );
    expect(screen.getByTestId('chat-user').textContent).toBe('나: 안녕');
    expect((input as HTMLTextAreaElement).value).toBe('');
  });

  test('while it answers the button stops it, and the proposal waits', async () => {
    const { chat } = await shown(
      streamed(
        compatibleReply('', [
          {
            id: 'c',
            name: 'delete_object',
            input: { kind: 'entity', id: 'tag' },
          },
        ]),
      ),
      (signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
    );
    useLocal();
    type('chat-input', '태그를 지워 줘');
    fireEvent.click(screen.getByTestId('chat-send'));
    await screen.findByTestId('chat-proposal');
    expect(screen.getAllByTestId('chat-change-removed').length).toBeGreaterThan(
      0,
    );
    const apply = screen.getByTestId('chat-apply');
    expect(apply.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByTestId('chat-stop'));
    await screen.findByTestId('chat-send');
    expect(apply.getAttribute('aria-disabled')).toBeNull();
    await act(() => chat.getState().discard());
    expect(screen.queryByTestId('chat-proposal')).toBeNull();
  });
});
