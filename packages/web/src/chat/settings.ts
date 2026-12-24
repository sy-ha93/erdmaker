import type { KeyValueStore } from '../state/kv';
import { CLAUDE_MODELS } from './claude';

/** The key of the chat's settings in the browser's store. */
export const CHAT_KEY = 'chat';

export type Provider = 'claude' | 'compatible';

export interface ChatSettings {
  provider: Provider;
  claude: { model: string; key: string };
  compatible: { url: string; model: string; key: string };
  /** Keep the keys in this browser; otherwise they go with the window. */
  keepKeys: boolean;
}

export const defaultSettings = (): ChatSettings => ({
  provider: 'claude',
  claude: { model: CLAUDE_MODELS[0]!, key: '' },
  compatible: { url: 'http://localhost:11434/v1', model: '', key: '' },
  keepKeys: false,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The remembered settings; anything not shaped as it should be is the default. */
export function parseSettings(value: unknown): ChatSettings {
  const settings = defaultSettings();
  if (!isRecord(value)) return settings;
  if (value.provider === 'compatible') settings.provider = 'compatible';
  settings.keepKeys = value.keepKeys === true;
  for (const part of ['claude', 'compatible'] as const) {
    const from = value[part];
    if (!isRecord(from)) continue;
    const to = settings[part] as Record<string, string>;
    for (const field of Object.keys(to)) {
      const text = from[field];
      if (typeof text === 'string') to[field] = text;
    }
  }
  return settings;
}

/** Writes the settings, the keys only when they are to be kept. */
export function rememberSettings(
  kv: KeyValueStore,
  settings: ChatSettings,
): Promise<boolean> {
  const { claude, compatible, keepKeys } = settings;
  return kv.put(CHAT_KEY, {
    ...settings,
    claude: { ...claude, key: keepKeys ? claude.key : '' },
    compatible: { ...compatible, key: keepKeys ? compatible.key : '' },
  });
}

const isHttpUrl = (text: string): boolean => {
  try {
    return /^https?:$/.test(new URL(text).protocol);
  } catch {
    return false;
  }
};

/** What is still missing of the chosen provider's fields, by field. */
export function settingsProblems(
  settings: ChatSettings,
): Partial<Record<'key' | 'model' | 'url', string>> {
  const { provider } = settings;
  const problems: Partial<Record<'key' | 'model' | 'url', string>> = {};
  if (settings[provider].model.trim() === '') {
    problems.model = '모델 이름을 적어 주세요.';
  }
  if (provider === 'claude') {
    if (settings.claude.key.trim() === '') {
      problems.key = 'API 키를 적어 주세요.';
    }
  } else if (!isHttpUrl(settings.compatible.url)) {
    problems.url = 'http:// 나 https:// 로 시작하는 주소를 적어 주세요.';
  }
  return problems;
}

export const isConfigured = (settings: ChatSettings): boolean =>
  Object.keys(settingsProblems(settings)).length === 0;
