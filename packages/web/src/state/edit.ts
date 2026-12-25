import {
  createEditor,
  type CommandResult,
  type Editor,
  type FileSystemAdapter,
  type Issue,
  type ReadonlyModel,
  type RejectionCode,
} from '@erdmaker/core';
import type { WriteAccess } from '../fs/permission';
import { refusalText } from '../view/refusal-text';
import type { Clock } from './clock';
import { createDiskRecord, type DiskRecord, type Reading } from './disk-record';
import { closeNotice, noticeReason, showNotice, type Notice } from './notices';
import { createSaveLine, type SaveLine, type SaveState } from './save';
import type { AppStore } from './store';

/** Who asked for an edit: the screen or `window.__erd` (appendix F). */
export type EditOrigin = 'ui' | 'debug';

/** What an edit gives back (appendix F `EditResult`). */
export type EditResult =
  | { ok: true; id?: string; ids?: (string | null)[]; changed: boolean }
  | {
      ok: false;
      code: RejectionCode | 'not-editable' | 'not-writable';
      message: string;
      index?: number;
    };

/** Why the editor was made anew (appendix F). */
export type ResetReason =
  'open' | 'switch' | 'external' | 'conflict' | 'partial-save';

/** One line of the command log (appendix F `CommandLogEntry`). */
export type CommandLogEntry =
  | {
      seq: number;
      kind: 'execute';
      origin: EditOrigin;
      model: string;
      command: unknown;
      ok: boolean;
      code?: string;
      id?: string;
      ids?: (string | null)[];
      changed?: boolean;
    }
  | {
      seq: number;
      kind: 'undo' | 'redo';
      origin: EditOrigin;
      model: string;
      ok: boolean;
      code?: string;
    }
  | { seq: number; kind: 'reset'; model: string; reason: ResetReason };

/** `state().edit` (appendix F). */
export interface EditState {
  permission: WriteAccess | 'none';
  save: SaveState;
  pending: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** The dialogs that stop editing (decision 25). `unsaved` is the switch's (FR-06). */
export type Dialog =
  { kind: 'conflict'; paths: string[] } | { kind: 'unsaved' };

/** The refusal toast (decision 24); `seq` tells two equal messages apart. */
export interface Toast {
  message: string;
  seq: number;
}

/** The conflict dialog's two answers (FR-07). */
export type ConflictChoice = 'theirs' | 'mine';

/** The `dialog-unsaved` answers (FR-06): leave without the edits, or stay. */
export type UnsavedChoice = 'discard' | 'cancel';

/** How long a toast stays (FR-16). */
export const TOAST_TIME = 6_000;

/** The command log's length; older lines are dropped (FR-04). */
export const LOG_LIMIT = 1_000;

export const NOT_EDITABLE_MESSAGE = 'the model cannot be edited now';
export const NOT_WRITABLE_MESSAGE = 'no permission to write the folder';

const notEditable = (): EditResult => ({
  ok: false,
  code: 'not-editable',
  message: NOT_EDITABLE_MESSAGE,
});
const notWritable = (): EditResult => ({
  ok: false,
  code: 'not-writable',
  message: NOT_WRITABLE_MESSAGE,
});

const isNotAllowed = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotAllowedError';

/** The model just read, to make an editor of (FR-04 "편집기"). */
export interface EditorSource {
  dir: string;
  model: ReadonlyModel;
  /** `listReservedFiles`'s answer; `undefined` when it failed. */
  reservedFiles?: readonly string[];
  /** What the read read: the disk text record starts from it (FR-07). */
  reading: Reading;
  /** The folder's adapter the saves write through. */
  fs: FileSystemAdapter;
  /** The read's `loadModel` issues and its `P02` issues, which an edit keeps around its own (FR-04 "문제 목록"). */
  loadIssues: readonly Issue[];
  projectIssues: readonly Issue[];
}

export interface EditingDeps {
  store: AppStore;
  clock: Clock;
  /** The app's side of decision 25: a model ready, no switch under way, the folder not lost. */
  open(): boolean;
  /** Asks for write permission on the opened folder; the request leaves within the call. */
  ask(): Promise<WriteAccess>;
  /** Puts an edited model on screen, with its issues (FR-04 3번·4번). */
  show(model: ReadonlyModel, issues: readonly Issue[]): void;
  /** Nothing is left to write: a reload put off meanwhile may run (FR-07 "언제 읽나"). */
  clean(): void;
  /** The edits are dropped and the folder read again at once (FR-06 save-partial, FR-07 "밖의 것 받기"). */
  force(reason: 'conflict' | 'partial-save'): void;
  /** A write ended: whoever waits for the work to end looks again. */
  settled(): void;
}

/**
 * The edit session of the opened folder (FR-04): the one place that makes
 * and calls the core's editor. An edit is checked (decision 25), asks for
 * write permission when it is still to be asked (FR-05), runs, is logged,
 * shown, and handed to the save line (FR-06).
 */
export interface Editing {
  /** A new editor for the model just read (FR-04, decision 12), logged as `reset`. */
  attach(source: EditorSource, reason: ResetReason): void;
  /** No model to edit: the folder holds none, could not be read, or is left. */
  detach(): void;
  /** The folder's write permission as known now. */
  setPermission(permission: WriteAccess | 'none'): void;
  run(
    kind: 'execute' | 'undo' | 'redo',
    command: unknown,
    origin: EditOrigin,
  ): Promise<EditResult>;
  /**
   * Runs a screen's command at once when it can be taken without asking
   * (granted, editable); `null` otherwise, and nothing is asked (F10 FR-12).
   */
  runGranted(command: unknown): EditResult | null;
  retry(): Promise<void>;
  /**
   * "버리고 옮기기" (FR-06): the edits not written are dropped now, before
   * the leave they were dropped for, so they are gone even when it fails or
   * is dropped. A new editor over the saved model `S` is shown and logged as
   * `reset` (`switch`).
   */
  discard(): void;
  resolveConflict(choice: ConflictChoice): void;
  closeToast(): void;
  /**
   * A refusal the screen found itself, shown as the same toast: a draft
   * whose target went away under it (FR-04 "편집 중인 칸").
   */
  refuse(message: string): void;
  /** Something an edit did besides, shown as the toast. */
  tell(message: string): void;
  /** `M`: the editor's model, else the model read last; `undefined` with no model. */
  model(): ReadonlyModel | undefined;
  /** The disk text record of the model on screen. */
  record(): DiskRecord | undefined;
  /** `M !== S`, and the edits were not dropped. */
  pending(): boolean;
  /** A write runs. */
  busy(): boolean;
  /** A write permission request is under way (FR-05): its answer may start a write. */
  waiting(): boolean;
  /** The saves wait for the user (a failure, a conflict) or the edits were dropped. */
  halted(): boolean;
  /** How many writes have begun on this editor. */
  writes(): number;
  /** Resolves once no write runs. */
  idle(): Promise<void>;
  /** Whether the editor has anything to undo or redo. */
  history(): boolean;
  /** A reload that changed nothing: its issues around the edit's own from now (FR-07 3번). */
  reread(loadIssues: readonly Issue[], projectIssues: readonly Issue[]): void;
  /** Stops taking edits while the app leaves the model (analysis 5.4), or takes them again. */
  block(blocked: boolean): void;
  /** Whether an edit would be taken now (decision 25). */
  editable(): boolean;
  /** The command log, oldest first. */
  commands(): readonly CommandLogEntry[];
  /** A folder opened: the log starts again at 1 (appendix F). */
  clearLog(): void;
  dispose(): void;
}

/** A plain copy of the command as given, or `null` when it cannot be copied (appendix F). */
function copyCommand(command: unknown): unknown {
  try {
    return structuredClone(command);
  } catch {
    return null;
  }
}

export function createEditing(deps: EditingDeps): Editing {
  const { store, clock } = deps;
  let editor: Editor | null = null;
  let line: SaveLine | null = null;
  let record: DiskRecord | undefined;
  let source: EditorSource | null = null;
  let dir = '';
  // The model read last, for a model the core cannot edit.
  let shown: ReadonlyModel | undefined;
  let loadIssues: readonly Issue[] = [];
  let projectIssues: readonly Issue[] = [];
  let permission: WriteAccess | 'none' = 'none';
  // A write permission request under way: no other edit is taken (FR-05).
  // Its answer is the session's only while `epoch` is the one it was asked in.
  let request: Promise<WriteAccess | null> | null = null;
  // Rises whenever the permission is set from outside (another folder, none).
  let epoch = 0;
  // What the editor was made of, to make it anew over `S` (`discard`).
  let reservedFiles: readonly string[] | undefined;
  // The edits were dropped: the forced reload brings a new editor.
  let dropped = false;
  let blocked = false;
  let disposed = false;
  let log: CommandLogEntry[] = [];
  let seq = 0;
  let toastTimer: number | undefined;
  let toastSeq = 0;

  function refresh(): void {
    const next: EditState = {
      permission,
      save: line?.state ?? 'idle',
      pending: pending(),
      canUndo: editor?.canUndo ?? false,
      canRedo: editor?.canRedo ?? false,
    };
    const now = store.getState().edit;
    if (
      now.permission !== next.permission ||
      now.save !== next.save ||
      now.pending !== next.pending ||
      now.canUndo !== next.canUndo ||
      now.canRedo !== next.canRedo
    ) {
      store.setState({ edit: next });
    }
  }

  function append(entry: CommandLogEntry): void {
    log.push(entry);
    if (log.length > LOG_LIMIT) log = log.slice(log.length - LOG_LIMIT);
  }

  function setNotices(change: (notices: Notice[]) => Notice[]): void {
    const notices = store.getState().notices;
    const next = change(notices);
    if (next !== notices) store.setState({ notices: next });
  }

  function pending(): boolean {
    return !dropped && (line?.pending() ?? false);
  }

  function editable(): boolean {
    return (
      !disposed &&
      editor !== null &&
      line !== null &&
      request === null &&
      !dropped &&
      !blocked &&
      (permission === 'granted' || permission === 'prompt') &&
      store.getState().dialog === null &&
      deps.open()
    );
  }

  function clearToast(): void {
    if (toastTimer !== undefined) clock.clearTimeout(toastTimer);
    toastTimer = undefined;
    if (store.getState().toast !== null) store.setState({ toast: null });
  }

  const toast = (message: string): void =>
    tell(`고치지 못했습니다: ${refusalText(message)}`);

  /** A new message replaces the toast and its timer (FR-16). */
  function tell(message: string): void {
    if (toastTimer !== undefined) clock.clearTimeout(toastTimer);
    toastSeq += 1;
    store.setState({
      toast: { message, seq: toastSeq },
    });
    toastTimer = clock.setTimeout(() => {
      toastTimer = undefined;
      store.setState({ toast: null });
    }, TOAST_TIME);
  }

  function issuesOf(own: readonly Issue[]): Issue[] {
    return [...loadIssues, ...own, ...projectIssues];
  }

  /** Runs the edit on the editor (FR-04 3번); permission is settled. */
  function apply(
    kind: 'execute' | 'undo' | 'redo',
    command: unknown,
    origin: EditOrigin,
  ): EditResult {
    const ed = editor!;
    const before = ed.model;
    const copied = kind === 'execute' ? copyCommand(command) : undefined;
    let result: CommandResult;
    if (kind === 'execute') result = ed.execute(command);
    else if (kind === 'undo') result = ed.undo();
    else result = ed.redo();
    seq += 1;
    if (!result.ok) {
      append(
        kind === 'execute'
          ? {
              seq,
              kind,
              origin,
              model: dir,
              command: copied,
              ok: false,
              code: result.code,
            }
          : { seq, kind, origin, model: dir, ok: false, code: result.code },
      );
      if (
        result.code !== 'nothing-to-undo' &&
        result.code !== 'nothing-to-redo'
      ) {
        toast(result.message);
      }
      refresh();
      return result.index === undefined
        ? { ok: false, code: result.code, message: result.message }
        : {
            ok: false,
            code: result.code,
            message: result.message,
            index: result.index,
          };
    }
    const changed = result.model !== before;
    const made: { id?: string; ids?: (string | null)[] } = {};
    if (result.id !== undefined) made.id = result.id;
    if (result.ids !== undefined) made.ids = [...result.ids];
    append(
      kind === 'execute'
        ? {
            seq,
            kind,
            origin,
            model: dir,
            command: copied,
            ok: true,
            ...made,
            changed,
          }
        : { seq, kind, origin, model: dir, ok: true },
    );
    if (changed) {
      deps.show(result.model, issuesOf(result.issues));
      line!.kick();
    }
    refresh();
    return { ok: true, ...made, changed };
  }

  function showPermission(next: WriteAccess | 'none'): void {
    permission = next;
    // The band says why an edit was refused, and goes once writing is granted (FR-16).
    if (next === 'granted' || next === 'none') {
      setNotices((notices) => closeNotice(notices, 'permission'));
    } else if (next === 'denied') {
      setNotices((notices) => showNotice(notices, { kind: 'permission' }));
    }
    refresh();
  }

  /**
   * Asks within the caller's call, or joins the request under way (FR-05).
   * Resolves with the answer, known to the session; `null` when the
   * permission was set from outside meanwhile (another folder): that answer
   * is not this session's and is dropped.
   */
  function askNow(): Promise<WriteAccess | null> {
    if (request !== null) return request;
    const asking = epoch;
    let asked: Promise<WriteAccess>;
    try {
      asked = deps.ask();
    } catch {
      asked = Promise.resolve('prompt');
    }
    const answer = asked
      .catch((): WriteAccess => 'prompt')
      .then((access) => {
        if (asking !== epoch || disposed) return null;
        request = null;
        showPermission(access);
        if (access !== 'granted') {
          setNotices((notices) => showNotice(notices, { kind: 'permission' }));
        }
        return access;
      });
    request = answer;
    return answer;
  }

  /** Runs `then` on the answer; whoever waits for the work looks again once it ran (FR-18). */
  function afterAnswer<T>(then: (access: WriteAccess | null) => T): Promise<T> {
    return askNow()
      .then(then)
      .finally(() => deps.settled());
  }

  /** A new editor and save line over `model`, writing through `fs`; `null` both when the core cannot edit it. */
  function makeEditor(
    model: ReadonlyModel,
    disk: DiskRecord,
    fs: FileSystemAdapter,
    rest?: 'idle' | 'saved',
  ): void {
    try {
      editor = createEditor(
        model,
        reservedFiles === undefined ? undefined : { reservedFiles },
      );
    } catch {
      // A model the core cannot edit (FR-01's conditions) is only shown.
      editor = null;
    }
    if (editor === null) {
      line = null;
      return;
    }
    const ed = editor;
    let made: SaveLine | null = null;
    made = createSaveLine({
      fs,
      record: disk,
      saved: model,
      current: () => ed.model,
      events: events(() => made),
      rest,
    });
    line = made;
  }

  /** What every new editor does after it is made: dialogs, bands and the log (FR-04). */
  function reset(reason: ResetReason): void {
    if (store.getState().dialog?.kind === 'conflict') {
      store.setState({ dialog: null });
    }
    // A new editor has nothing left to write (FR-16 save-failed).
    setNotices((notices) => closeNotice(notices, 'save-failed'));
    seq += 1;
    append({ seq, kind: 'reset', model: dir, reason });
    refresh();
  }

  const events = (own: () => SaveLine | null) => ({
    changed: () => {
      if (line === own()) refresh();
    },
    threw: (error: unknown) => {
      // Refused for permission: the next write asks again (FR-05), however the write ends.
      if (line === own() && isNotAllowed(error)) showPermission('prompt');
    },
    failed: (error: unknown) => {
      if (line !== own()) return;
      setNotices((notices) =>
        showNotice(notices, {
          kind: 'save-failed',
          reason: noticeReason(error),
        }),
      );
      refresh();
    },
    partial: (error: unknown) => {
      if (line !== own()) return;
      dropped = true;
      setNotices((notices) =>
        showNotice(closeNotice(notices, 'save-failed'), {
          kind: 'save-partial',
          reason: noticeReason(error),
        }),
      );
      refresh();
      deps.force('partial-save');
    },
    conflict: (paths: string[]) => {
      if (line !== own()) return;
      store.setState({ dialog: { kind: 'conflict', paths } });
      refresh();
    },
    clean: () => {
      if (line !== own()) return;
      setNotices((notices) => closeNotice(notices, 'save-failed'));
      refresh();
      deps.clean();
    },
    settled: () => deps.settled(),
  });

  return {
    attach(next, reason) {
      line?.stop();
      source = next;
      dir = next.dir;
      shown = next.model;
      loadIssues = next.loadIssues;
      projectIssues = next.projectIssues;
      reservedFiles = next.reservedFiles;
      dropped = false;
      record = createDiskRecord(next.reading);
      makeEditor(next.model, record, next.fs);
      reset(reason);
    },

    detach() {
      line?.stop();
      line = null;
      editor = null;
      source = null;
      shown = undefined;
      record = undefined;
      dropped = false;
      if (store.getState().dialog?.kind === 'conflict') {
        store.setState({ dialog: null });
      }
      refresh();
    },

    setPermission(next) {
      // Another folder, or none: a request of the one before is no longer this session's (FR-05).
      epoch += 1;
      request = null;
      showPermission(next);
    },

    run(kind, command, origin) {
      if (!editable()) return Promise.resolve(notEditable());
      if (permission === 'granted') {
        return Promise.resolve(apply(kind, command, origin));
      }
      // `prompt`: asked before any await, within the user's action (FR-05).
      const ed = editor;
      return afterAnswer((access) => {
        if (access === null) return notEditable();
        if (access !== 'granted') return notWritable();
        if (editor !== ed || !editable()) return notEditable();
        return apply(kind, command, origin);
      });
    },

    runGranted(command) {
      if (!editable() || permission !== 'granted') return null;
      return apply('execute', command, 'ui');
    },

    retry() {
      const own = line;
      // Not while the app leaves the model: a write runs in its own generation (FR-06).
      if (own === null || disposed || blocked || !deps.open()) {
        return Promise.resolve();
      }
      // Only `granted` writes at once; `denied` is not editable (FR-05) and refuses.
      if (permission === 'granted') {
        own.retry();
        return Promise.resolve();
      }
      if (permission !== 'prompt') return Promise.resolve();
      // A write refused for permission asks again within this click, or
      // joins the request under way (FR-05). The answer may come after the
      // app began to leave or the edits were dropped: then nothing is written.
      return afterAnswer((access) => {
        if (
          access === 'granted' &&
          line === own &&
          !dropped &&
          !blocked &&
          !disposed &&
          deps.open()
        ) {
          own.retry();
        }
      });
    },

    discard() {
      const own = line;
      if (own === null || source === null || record === undefined) return;
      if (dropped || (!own.pending() && !own.halted())) return;
      own.stop();
      const saved = own.saved;
      // `S` is on disk: the status it had with nothing to write stays (FR-06, appendix E.1).
      makeEditor(saved, record, source.fs, own.rest);
      shown = saved;
      deps.show(saved, issuesOf(editor?.issues ?? []));
      reset('switch');
      // A reload put off for the edits may run now (FR-07 "언제 읽나").
      deps.clean();
    },

    resolveConflict(choice) {
      if (store.getState().dialog?.kind !== 'conflict' || line === null) return;
      store.setState({ dialog: null });
      if (choice === 'mine') {
        line.overwrite();
        return;
      }
      dropped = true;
      refresh();
      deps.force('conflict');
    },

    closeToast: clearToast,
    refuse: toast,
    tell,

    model: () => editor?.model ?? shown,
    record: () => record,
    pending,
    busy: () => line?.busy() ?? false,
    waiting: () => request !== null,
    halted: () => dropped || (line?.halted() ?? false),
    writes: () => line?.writes() ?? 0,
    idle: () => line?.idle() ?? Promise.resolve(),
    history: () => (editor?.canUndo ?? false) || (editor?.canRedo ?? false),

    reread(nextLoad, nextProject) {
      loadIssues = nextLoad;
      projectIssues = nextProject;
    },

    block(next) {
      blocked = next;
    },

    editable,

    commands: () =>
      Object.freeze(structuredClone(log).map((entry) => Object.freeze(entry))),

    clearLog() {
      log = [];
      seq = 0;
    },

    dispose() {
      disposed = true;
      line?.stop();
      if (toastTimer !== undefined) clock.clearTimeout(toastTimer);
      toastTimer = undefined;
    },
  };
}
