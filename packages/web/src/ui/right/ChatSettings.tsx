import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { CLAUDE_MODELS } from '../../chat/claude';
import {
  isConfigured,
  settingsProblems,
  type ChatSettings as Settings,
  type Provider,
} from '../../chat/settings';
import { useChat } from '../chat-context';
import { Check } from './Check';
import { focusNext } from './focus-next';

const PROVIDERS: { provider: Provider; label: string }[] = [
  { provider: 'claude', label: 'Claude API' },
  { provider: 'compatible', label: '로컬·호환 서버' },
];

/** Whether the key of the server before would go to another one. */
function keepsKeyElsewhere(before: Settings, after: Settings): boolean {
  const { url, key } = before.compatible;
  if (key === '' || after.compatible.key !== key || !URL.canParse(url)) {
    return false;
  }
  return (
    !URL.canParse(after.compatible.url) ||
    new URL(url).origin !== new URL(after.compatible.url).origin
  );
}

/** Who answers the chat: Claude with the person's key, or an OpenAI-compatible server. */
export function ChatSettings() {
  const saved = useChat((state) => state.settings);
  const save = useChat((state) => state.saveSettings);
  const open = useChat((state) => state.openSettings);
  const [settings, setSettings] = useState<Settings>(saved);
  const [tried, setTried] = useState(false);
  const [keyDropped, setKeyDropped] = useState(false);
  const keepId = useId();
  const listId = useId();
  const { provider } = settings;
  const problems = tried ? settingsProblems(settings) : {};

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!isConfigured(settings)) return;
    if (keepsKeyElsewhere(saved, settings)) {
      const compatible = { ...settings.compatible, key: '' };
      setSettings({ ...settings, compatible });
      setKeyDropped(true);
      // Its form is not the one shown: there is nothing to ask in it.
      if (provider === 'compatible') return;
      save({ ...settings, compatible });
    } else save(settings);
    focusNext('chat-input');
  };

  const setField = (field: string, value: string) =>
    setSettings({
      ...settings,
      [provider]: { ...settings[provider], [field]: value },
    });
  const values = settings[provider] as Record<string, string>;

  const field = (
    name: 'url' | 'model' | 'key',
    label: string,
    extra: { placeholder?: string; list?: string; hint?: ReactNode } = {},
  ) => (
    <ChatField
      name={name}
      label={label}
      value={values[name]!}
      error={
        problems[name] ??
        (name === 'key' && keyDropped && values.key === ''
          ? '서버가 바뀌어 전 서버의 키를 지웠습니다. 새 서버의 키를 적거나, 필요 없으면 그대로 저장하세요.'
          : undefined)
      }
      onChange={(value) => setField(name, value)}
      {...extra}
    />
  );

  return (
    <form
      className="chat-settings"
      data-testid="chat-settings"
      onSubmit={submit}
      noValidate
    >
      <h2 className="form-title">AI 연결</h2>
      <div className="radios" role="radiogroup" aria-label="AI 제공자">
        {PROVIDERS.map((item) => (
          <button
            key={item.provider}
            type="button"
            role="radio"
            className="radio"
            data-testid={`chat-provider-${item.provider}`}
            aria-checked={provider === item.provider}
            onClick={() => {
              setSettings({ ...settings, provider: item.provider });
              setTried(false);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="form-fields" key={provider}>
        {provider === 'claude' ? (
          <>
            {field('key', 'API 키', {
              placeholder: 'sk-ant-…',
              hint: 'Claude Console에서 만든 키입니다. 쓴 만큼 그 계정에 청구됩니다.',
            })}
            {field('model', '모델', { list: listId })}
            <datalist id={listId}>
              {CLAUDE_MODELS.map((model) => (
                <option key={model} value={model} />
              ))}
            </datalist>
          </>
        ) : (
          <>
            {field('url', '서버 주소', {
              hint: 'OpenAI 호환 주소입니다. Ollama는 http://localhost:11434/v1, LM Studio는 http://localhost:1234/v1 입니다.',
            })}
            {field('model', '모델', {
              hint: '도구 호출이 되는 모델이어야 합니다. 도구 설명이 길어 컨텍스트 32K 이상을 권합니다.',
            })}
            {field('key', 'API 키 (없으면 비워 두세요)')}
          </>
        )}
        <div className="chat-keep">
          <Check
            id={keepId}
            data-testid="chat-keep-keys"
            locked={false}
            checked={settings.keepKeys}
            onToggle={(keepKeys) => setSettings({ ...settings, keepKeys })}
          />
          <label htmlFor={keepId}>API 키를 이 브라우저에 저장</label>
        </div>
      </div>
      <p className="chat-hint">
        대화와 모델의 구조(이름, 타입, 정의)를 고른 곳으로 보냅니다. 키는 그
        요청에만 싣고 이 컴퓨터에만 두며, 저장하지 않으면 창을 닫을 때
        없어집니다.
      </p>
      <div className="form-actions">
        <button
          type="submit"
          className="button primary"
          data-testid="chat-settings-save"
        >
          저장
        </button>
        {isConfigured(saved) && (
          <button
            type="button"
            className="button"
            data-testid="chat-settings-cancel"
            onClick={() => {
              open(false);
              focusNext('chat-input');
            }}
          >
            취소
          </button>
        )}
      </div>
    </form>
  );
}

function ChatField({
  name,
  label,
  value,
  error,
  hint,
  onChange,
  ...input
}: {
  name: 'url' | 'model' | 'key';
  label: string;
  value: string;
  error?: string;
  hint?: ReactNode;
  placeholder?: string;
  list?: string;
  onChange(value: string): void;
}) {
  const id = useId();
  const noteId = useId();
  return (
    <div className="form-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        {...input}
        id={id}
        type={name === 'key' ? 'password' : 'text'}
        className="input"
        data-testid={`chat-field-${name}`}
        autoComplete="off"
        spellCheck={false}
        aria-invalid={error === undefined ? undefined : true}
        aria-describedby={error || hint ? noteId : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {error !== undefined ? (
        <span
          className="chat-hint chat-error"
          id={noteId}
          data-testid={`chat-error-${name}`}
          role="alert"
        >
          {error}
        </span>
      ) : (
        hint && (
          <span className="chat-hint" id={noteId}>
            {hint}
          </span>
        )
      )}
    </div>
  );
}
