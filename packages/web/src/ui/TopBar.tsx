import { useEffect } from 'react';
import type { Level, Names } from '../state/memory';
import { currentModelLabel, modelLabel } from './labels';
import { useApp } from './store-context';

/** Puts the focus in the left panel's search box (FR-10 "검색으로 가기"). */
export function focusSearch(): void {
  document
    .querySelector<HTMLInputElement>('[data-testid="search-input"]')
    ?.focus();
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** The bar on top (FR-10, appendix D), left to right. */
export function TopBar() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const ctrlK =
        (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      const slash =
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !typing(event.target);
      if (!ctrlK && !slash) return;
      event.preventDefault();
      focusSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="top-bar" data-testid="top-bar">
      <span className="product-name">erdmaker</span>
      <ModelChoice />
      <FolderName />
      <span className="top-bar-gap" />
      <Display />
      <button
        type="button"
        className="button"
        data-testid="focus-search"
        title="검색 (Ctrl+K, /)"
        onClick={focusSearch}
      >
        검색
      </button>
      <button
        type="button"
        className="button"
        data-testid="fit-view"
        // The canvas comes in stage 7; until then this does nothing.
        onClick={() => undefined}
      >
        화면 맞춤
      </button>
      <IssuesButton />
      <SyncStatus />
    </header>
  );
}

function ModelChoice() {
  const models = useApp((state) => state.models);
  const value = useApp((state) => state.switching ?? state.model ?? '');
  const label = useApp(currentModelLabel);
  const selectModel = useApp((state) => state.selectModel);
  if (models.length < 2) {
    return (
      <span className="model-name" data-testid="model-name">
        {label}
      </span>
    );
  }
  return (
    <select
      className="model-select"
      data-testid="model-select"
      aria-label="모델"
      value={value}
      onChange={(event) => void selectModel(event.target.value)}
    >
      {models.map((model) => (
        <option key={model.dir} value={model.dir}>
          {modelLabel(model)}
        </option>
      ))}
    </select>
  );
}

function FolderName() {
  const folder = useApp((state) => state.folder?.name ?? '');
  const openFolder = useApp((state) => state.openFolder);
  return (
    <>
      <span className="folder-name" data-testid="folder-name">
        {folder}
      </span>
      <button
        type="button"
        className="button"
        data-testid="open-other-folder"
        // No await before it: the folder picker needs this click's activation.
        onClick={() => void openFolder()}
      >
        다른 폴더 열기
      </button>
    </>
  );
}

interface Choice<T extends string> {
  value: T;
  label: string;
}

const NAMES: Choice<Names>[] = [
  { value: 'logical', label: '논리명' },
  { value: 'physical', label: '물리명' },
];

const LEVELS: Choice<Level>[] = [
  { value: 'entity', label: '엔터티' },
  { value: 'key', label: '키' },
  { value: 'attribute', label: '속성' },
];

/** A row of radio buttons (P-06: `role="radio"` and `aria-checked`). */
function Radios<T extends string>({
  label,
  prefix,
  choices,
  value,
  disabled,
  onChoose,
}: {
  label: string;
  prefix: string;
  choices: Choice<T>[];
  value: T;
  disabled: boolean;
  onChoose(value: T): void;
}) {
  return (
    <div className="radios" role="radiogroup" aria-label={label}>
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          role="radio"
          className="radio"
          aria-checked={choice.value === value}
          data-testid={`${prefix}-${choice.value}`}
          disabled={disabled}
          onClick={() => onChoose(choice.value)}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** The open tab's names and level (decision 17). */
function Display() {
  const names = useApp((state) => state.names);
  const level = useApp((state) => state.level);
  const noTab = useApp((state) => state.activeTab === null);
  const setNames = useApp((state) => state.setNames);
  const setLevel = useApp((state) => state.setLevel);
  return (
    <>
      <Radios
        label="이름"
        prefix="names"
        choices={NAMES}
        value={names}
        disabled={noTab}
        onChoose={setNames}
      />
      <Radios
        label="표시 수준"
        prefix="level"
        choices={LEVELS}
        value={level}
        disabled={noTab}
        onChoose={setLevel}
      />
    </>
  );
}

function IssuesButton() {
  const errors = useApp((state) => state.issues.errors);
  const warnings = useApp((state) => state.issues.warnings);
  const setRightTab = useApp((state) => state.setRightTab);
  return (
    <button
      type="button"
      className="button"
      data-testid="issues-button"
      onClick={() => setRightTab('issues')}
    >
      {errors === 0 && warnings === 0
        ? '문제 없음'
        : `오류 ${errors} · 경고 ${warnings}`}
    </button>
  );
}

function SyncStatus() {
  const text = useApp((state) =>
    state.status === 'loading' || state.switching !== null
      ? '읽는 중'
      : state.folderLost
        ? '폴더에 접근할 수 없음'
        : state.watch === 'polling'
          ? '주기적으로 확인 중'
          : '폴더와 같음',
  );
  return (
    <span className="sync-status" data-testid="sync-status">
      {text}
    </span>
  );
}
