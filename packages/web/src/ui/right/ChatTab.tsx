import type { PendingChange } from '@erdmaker/mcp/toolbox';
import { useContext, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { ChatItem } from '../../chat/chat';
import { isConfigured } from '../../chat/settings';
import { toolLabel } from '../../chat/tool-labels';
import { proposedName } from '../../view/proposed-name';
import { refusalText } from '../../view/refusal-text';
import { ChatContext, useChat } from '../chat-context';
import { useApp } from '../store-context';
import { ChatSettings } from './ChatSettings';
import { focusNext } from './focus-next';

/** The AI chat tab: the settings until they are complete, then the chat. */
export function ChatTab() {
  return useContext(ChatContext) === null ? null : <ChatPane />;
}

function ChatPane() {
  const showSettings = useChat(
    (state) => state.settingsOpen || !isConfigured(state.settings),
  );
  return showSettings ? <ChatSettings /> : <Chat />;
}

function Chat() {
  const modelName = useChat(
    ({ settings }) => settings[settings.provider].model,
  );
  const startOver = useChat((state) => state.startOver);
  const openSettings = useChat((state) => state.openSettings);
  return (
    <section className="chat" data-testid="chat" aria-label="AI 대화">
      <div className="chat-head">
        <span className="chat-model" title={modelName}>
          {modelName}
        </span>
        <button
          type="button"
          className="button small"
          data-testid="chat-new"
          onClick={startOver}
        >
          새 대화
        </button>
        <button
          type="button"
          className="button small"
          data-testid="chat-open-settings"
          onClick={() => {
            openSettings(true);
            focusNext('chat-field-model');
          }}
        >
          설정
        </button>
      </div>
      <Log />
      <ProposalCard />
      <Composer />
    </section>
  );
}

/** How near its end the log must be to follow what is added. */
const NEAR_END = 48;

function Log() {
  const items = useChat((state) => state.items);
  const busy = useChat((state) => state.busy);
  const canRetry = useChat((state) => state.canRetry);
  const retry = useChat((state) => state.retry);
  const log = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const top = useRef(0);
  const last = items.at(-1);

  useLayoutEffect(() => {
    // What the person just sent is always shown.
    if (last?.kind === 'user') following.current = true;
    const element = log.current;
    if (element && following.current) element.scrollTop = element.scrollHeight;
  }, [items, busy, last]);

  useLayoutEffect(() => {
    const element = log.current!;
    // The proposal's card takes room from the log: its end stays in sight.
    const observer = new ResizeObserver(() => {
      if (following.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={log}
      className="chat-log"
      data-testid="chat-log"
      role="log"
      aria-label="대화 내용"
      aria-busy={busy}
      tabIndex={0}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        const nearEnd = scrollHeight - scrollTop - clientHeight < NEAR_END;
        // Only the person scrolls up; what is added only moves the end away.
        if (nearEnd) following.current = true;
        else if (scrollTop < top.current) following.current = false;
        top.current = scrollTop;
      }}
    >
      {items.length === 0 && !busy && (
        <p className="panel-empty" data-testid="chat-empty">
          만들거나 고칠 것을 말해 주세요. 예: “회원과 주문을 관리하는 테이블을
          만들어 줘”, “고른 테이블에 등록일시를 더해 줘”. AI의 편집은 제안으로
          모이고, 적용을 눌러야 모델이 바뀝니다.
        </p>
      )}
      {items.map((item) => (
        <Item key={item.id} item={item} />
      ))}
      {busy && last?.kind !== 'assistant' && (
        <p className="chat-waiting" data-testid="chat-waiting">
          생각하는 중…
        </p>
      )}
      {canRetry && (
        <button
          type="button"
          className="button small"
          data-testid="chat-retry"
          onClick={() => {
            void retry();
            focusNext('chat-input');
          }}
        >
          다시 시도
        </button>
      )}
    </div>
  );
}

function Item({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case 'user':
    case 'assistant':
      return (
        <div
          className={`chat-message ${item.kind}`}
          data-testid={`chat-${item.kind}`}
        >
          <span className="visually-hidden">
            {item.kind === 'user' ? '나: ' : 'AI: '}
          </span>
          {item.text}
        </div>
      );
    case 'tool':
      return (
        <div
          className="chat-tool"
          data-testid="chat-tool"
          data-state={item.state}
          title={item.error}
        >
          {toolLabel(item.name, item.input)}
          {item.state === 'running' && ' …'}
          {item.state === 'error' && ' (거부됨)'}
        </div>
      );
    case 'note':
      return (
        <p
          className={
            item.tone === 'error' ? 'chat-note chat-error' : 'chat-note'
          }
          data-testid="chat-note"
        >
          {item.text}
        </p>
      );
  }
}

const CHANGES: Record<PendingChange['change'], { mark: string; text: string }> =
  {
    added: { mark: '+', text: '추가' },
    modified: { mark: '~', text: '변경' },
    removed: { mark: '−', text: '삭제' },
  };

const KINDS: Record<PendingChange['kind'], string> = {
  entity: '엔터티',
  relationship: '관계',
  subtype: '서브타입',
  subjectArea: '주제영역',
  layout: '배치',
  dictionary: '단어사전',
};

/** The edits proposed, waiting for the person. */
function ProposalCard() {
  const proposal = useChat((state) => state.proposal);
  const waiting = useChat((state) => state.busy || state.settling);
  const apply = useChat((state) => state.apply);
  const discard = useChat((state) => state.discard);
  const canWrite = useApp(
    ({ edit }) => edit.permission === 'granted' || edit.permission === 'prompt',
  );
  const model = useApp((state) => state.loaded?.model);
  if (proposal === null) return null;
  const nameOf = (kind: keyof typeof KINDS, id: string | undefined) =>
    id === undefined || model === undefined
      ? undefined
      : proposedName(model, proposal.ok ? proposal.commands : [], kind, id);
  const locked = waiting || !proposal.ok || !canWrite;
  return (
    <section
      className="chat-proposal"
      data-testid="chat-proposal"
      aria-label="AI의 제안"
    >
      <h3 className="chat-proposal-title">
        {proposal.ok ? `제안 · 파일 ${proposal.changes.length}개` : '제안'}
      </h3>
      {proposal.ok ? (
        <>
          <ul className="chat-changes">
            {proposal.changes.map(({ change, kind, id, file }) => (
              <li
                key={`${change} ${file}`}
                className={`chat-change ${change}`}
                data-testid={`chat-change-${change}`}
              >
                <span aria-hidden="true">{CHANGES[change].mark}</span>
                <span className="chat-change-name" title={id}>
                  {nameOf(kind, id) ?? id ?? file}
                </span>
                <span className="chat-change-kind">
                  {KINDS[kind]} {CHANGES[change].text}
                </span>
              </li>
            ))}
          </ul>
          <details className="chat-commands">
            <summary>명령 {proposal.commands.length}개 보기</summary>
            <pre>
              {proposal.commands
                .map((command) => JSON.stringify(command))
                .join('\n')}
            </pre>
          </details>
        </>
      ) : (
        <p className="chat-note chat-error" data-testid="chat-stale">
          모델이 바뀌어 이 제안을 적용할 수 없습니다:{' '}
          {refusalText(proposal.message)}
        </p>
      )}
      <div className="form-actions">
        <button
          type="button"
          className="button primary small"
          data-testid="chat-apply"
          aria-disabled={locked ? true : undefined}
          onClick={() => {
            if (!locked) void apply().then(() => focusNext('chat-input'));
          }}
        >
          적용
        </button>
        <button
          type="button"
          className="button small"
          data-testid="chat-discard"
          aria-disabled={waiting ? true : undefined}
          onClick={() => {
            if (!waiting) void discard().then(() => focusNext('chat-input'));
          }}
        >
          버리기
        </button>
      </div>
    </section>
  );
}

function Composer() {
  const draft = useChat((state) => state.draft);
  const setDraft = useChat((state) => state.setDraft);
  const busy = useChat((state) => state.busy);
  const send = useChat((state) => state.send);
  const stop = useChat((state) => state.stop);
  const ready = useApp((state) => state.loaded !== null);
  const settling = useChat((state) => state.settling);
  const locked = !ready || settling || draft.trim() === '';

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter while Korean is being composed ends the syllable, not the message.
    if (event.key !== 'Enter' || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (!locked && !busy) void send();
  };

  return (
    <div className="chat-composer">
      <textarea
        className="input"
        data-testid="chat-input"
        aria-label="AI에게 보낼 말"
        placeholder="Enter로 보내고 Shift+Enter로 줄을 바꿉니다"
        rows={3}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {/* One button in one place, so the focus stays on it. */}
      <button
        type="button"
        className={busy ? 'button' : 'button primary'}
        data-testid={busy ? 'chat-stop' : 'chat-send'}
        aria-disabled={!busy && locked ? true : undefined}
        onClick={() => {
          if (busy) stop();
          else if (!locked) void send();
        }}
      >
        {busy ? '멈추기' : '보내기'}
      </button>
    </div>
  );
}
