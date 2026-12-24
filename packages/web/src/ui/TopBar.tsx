import { Fragment, useEffect, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { Level, Names } from '../state/memory';
import type { AppState } from '../state/store';
import { CodeIcon, FitIcon, FolderIcon, SearchIcon, TurnIcon } from './icons';
import { currentModelLabel, modelLabel } from './labels';
import { dropDrafts } from './right/drafts';
import { canEdit } from './right/editable';
import { modalOpen, typing } from './shortcuts';
import { useApp } from './store-context';
import { useWindowWidth } from './window-width';

/** Puts the focus in the left panel's search box (FR-10 "검색으로 가기"), its tab open first. */
function focusSearch(setLeftTab: AppState['setLeftTab']): void {
  flushSync(() => setLeftTab('model'));
  document
    .querySelector<HTMLInputElement>('[data-testid="search-input"]')
    ?.focus();
}

/** The bar on top (FR-10, appendix D), left to right. */
export function TopBar() {
  const fitView = useApp((state) => state.fitView);
  const setDdl = useApp((state) => state.setDdl);
  const setLeftTab = useApp((state) => state.setLeftTab);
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
      if (modalOpen()) {
        // The browser's own Ctrl+K (its address bar search) stays off too.
        if (ctrlK) event.preventDefault();
        return;
      }
      event.preventDefault();
      focusSearch(setLeftTab);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setLeftTab]);

  return (
    <header className="top-bar" data-testid="top-bar">
      <span className="product-name">erdmaker</span>
      <ModelChoice />
      <FolderName />
      <span className="top-bar-gap" />
      <Display />
      <BarButton
        id="focus-search"
        label="검색"
        title="검색 (Ctrl+K, /)"
        icon={<SearchIcon />}
        onClick={() => focusSearch(setLeftTab)}
      />
      <BarButton
        id="fit-view"
        label="화면 맞춤"
        icon={<FitIcon />}
        onClick={fitView}
      />
      <BarButton
        id="open-ddl"
        label="내보내기"
        title="DDL·DBML·Mermaid·엑셀 내보내기, DDL·DBML 가져오기"
        icon={<CodeIcon />}
        onClick={() => setDdl('export')}
      />
      <UndoRedo />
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
      <span className="model-name" data-testid="model-name" title={label}>
        {label}
      </span>
    );
  }
  return (
    <select
      className="model-select"
      data-testid="model-select"
      aria-label="모델"
      // Cut with … when narrow (the CSS): the whole name on hover.
      title={label}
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

/**
 * Under these window widths (F10 단계 4 리뷰 3회차, 단계 5) "다른 폴더 열기",
 * "검색" and "화면 맞춤" are 32px icon buttons named by their labels, and
 * then the folder's name leaves the bar for that name, so the model's name
 * keeps its 96px at 1024px beside the Design System's 40px segments.
 */
const ICON_BELOW = 1280;
const NO_FOLDER_NAME_BELOW = 1200;

/**
 * A text button of the bar (40px), a 32px icon button under `ICON_BELOW`
 * named by its label; `title` is the hint shown on hover either way.
 */
function BarButton({
  id,
  label,
  title,
  icon,
  onClick,
}: {
  id: string;
  label: string;
  title?: string;
  icon: ReactNode;
  onClick(): void;
}) {
  const narrow = useWindowWidth() < ICON_BELOW;
  return (
    <button
      type="button"
      className={narrow ? 'button small top-icon' : 'button'}
      data-testid={id}
      aria-label={narrow ? label : undefined}
      title={narrow ? (title ?? label) : title}
      onClick={onClick}
    >
      {narrow ? icon : label}
    </button>
  );
}

function FolderName() {
  const folder = useApp((state) => state.folder?.name ?? '');
  const openFolder = useApp((state) => state.openFolder);
  const windowWidth = useWindowWidth();
  const icon = windowWidth < ICON_BELOW;
  const nameHidden = windowWidth < NO_FOLDER_NAME_BELOW;
  const label = nameHidden ? `다른 폴더 열기 (${folder})` : '다른 폴더 열기';
  return (
    <>
      <span
        className="folder-name"
        data-testid="folder-name"
        title={folder}
        hidden={nameHidden}
      >
        {folder}
      </span>
      <button
        type="button"
        className={icon ? 'button small top-icon' : 'button'}
        data-testid="open-other-folder"
        aria-label={icon ? label : undefined}
        title={icon ? label : undefined}
        // No await before it: the folder picker needs this click's activation.
        onClick={() => void openFolder()}
      >
        {icon ? <FolderIcon /> : '다른 폴더 열기'}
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

/**
 * A row of radio buttons (P-06: `role="radio"` and `aria-checked`) drawn as
 * the Design System's segment.
 */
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
    <div className="radios segment" role="radiogroup" aria-label={label}>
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

/**
 * The problem count as a badge (appendix J): danger with errors, warning
 * with warnings only, success with none. A press turns the right panel to
 * the issues tab.
 */
function IssuesButton() {
  const errors = useApp((state) => state.issues.errors);
  const warnings = useApp((state) => state.issues.warnings);
  const setRightTab = useApp((state) => state.setRightTab);
  const tone = errors > 0 ? 'danger' : warnings > 0 ? 'warning' : 'success';
  return (
    <button
      type="button"
      className="button issues-button"
      data-testid="issues-button"
      onClick={() => setRightTab('issues')}
    >
      <span className="badge" data-tone={tone}>
        <span className="badge-dot" aria-hidden="true" />
        {errors === 0 && warnings === 0
          ? '문제 없음'
          : `오류 ${errors} · 경고 ${warnings}`}
      </span>
    </button>
  );
}

/**
 * 실행 취소 and 다시 실행 (F10 FR-08, decision 19): off with nothing to
 * undo or redo or while the model cannot be edited. A press keeps the focus
 * where it is, so a cell being edited is not committed by leaving it; with
 * one, the press only drops its text, as Escape.
 */
function UndoRedo() {
  const editable = useApp(canEdit);
  const canUndo = useApp((state) => state.edit.canUndo);
  const canRedo = useApp((state) => state.edit.canRedo);
  const undo = useApp((state) => state.undo);
  const redo = useApp((state) => state.redo);
  const press = (run: () => Promise<unknown>) => () => {
    if (dropDrafts()) return;
    void run();
  };
  const buttons = [
    { id: 'undo', label: '실행 취소', on: canUndo, run: () => undo() },
    { id: 'redo', label: '다시 실행', on: canRedo, run: () => redo() },
  ];
  return (
    <>
      {buttons.map((button) => (
        <button
          key={button.id}
          type="button"
          className="button small top-icon"
          data-testid={button.id}
          aria-label={button.label}
          title={button.label}
          disabled={!editable || !button.on}
          onMouseDown={(event) => event.preventDefault()}
          onClick={press(button.run)}
        >
          <TurnIcon mirrored={button.id === 'redo'} />
        </button>
      ))}
    </>
  );
}

type SyncState =
  | 'lost'
  | 'conflict'
  | 'failed'
  | 'saving'
  | 'reading'
  | 'saved'
  | 'polling'
  | 'same';

/** Appendix E.1: the first that holds, top down. */
function syncState(state: AppState): SyncState {
  if (state.folderLost) return 'lost';
  if (state.dialog?.kind === 'conflict') return 'conflict';
  if (state.edit.save === 'failed') return 'failed';
  if (state.edit.save === 'saving') return 'saving';
  if (state.status === 'loading' || state.switching !== null) return 'reading';
  if (state.edit.save === 'saved') return 'saved';
  if (state.watch === 'polling') return 'polling';
  return 'same';
}

const SYNC: Record<
  SyncState,
  { text: string; tone: 'success' | 'warning' | 'destructive' }
> = {
  lost: { text: '폴더에 접근할 수 없음', tone: 'destructive' },
  conflict: { text: '밖에서 바뀐 파일과 겹침', tone: 'destructive' },
  failed: { text: '저장하지 못함', tone: 'destructive' },
  saving: { text: '저장 중', tone: 'warning' },
  reading: { text: '읽는 중', tone: 'warning' },
  saved: { text: '파일에 저장됨', tone: 'success' },
  polling: { text: '주기적으로 확인 중', tone: 'success' },
  same: { text: '폴더와 같음', tone: 'success' },
};

/** The folder's state and the save's in one (F10 FR-16, appendix E.1). */
function SyncStatus() {
  const state = useApp(syncState);
  const polling = useApp((s) => s.watch === 'polling');
  const { text, tone } = SYNC[state];
  // Saved while polling is two lines (appendix E.1), each whole; the " · "
  // between them is read out, not shown.
  const lines =
    state === 'saved' && polling ? [text, SYNC.polling.text] : [text];
  return (
    // A fixed box (the CSS) as wide as the longest line: the buttons before
    // it stay put as it changes, and no text is cut.
    <span className="sync-status" data-testid="sync-status" data-state={state}>
      <span className="sync-dot" data-tone={tone} aria-hidden="true" />
      <span className="sync-text">
        {lines.map((line, k) => (
          <Fragment key={k}>
            {k > 0 ? <span className="visually-hidden"> · </span> : null}
            <span className="sync-line">{line}</span>
          </Fragment>
        ))}
      </span>
    </span>
  );
}
