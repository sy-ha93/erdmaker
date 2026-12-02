import {
  findModels,
  loadModel,
  validateModel,
  type FileSystemAdapter,
  type FoundModels,
  type Issue,
  type ReadonlyModel,
} from '@erdmaker/core';
import { createHandleFileSystem } from '../fs/handle-fs';
import {
  copyExample,
  EXAMPLE_FOLDER,
  folderFromDrop,
  getOpfsRoot,
  isSupported,
  openOpfs,
  pickFolder,
  queryReadAccess,
  requestReadAccess,
  sameFolder,
  type HostWindow,
  type ReadAccess,
} from '../fs/open';
import { probeRoot, type RootState } from '../fs/probe';
import { watchFolder, type WatchDeps } from '../fs/watch';
import type { Clock, Listenable, VisibleDocument } from './clock';
import {
  createGenerations,
  type Generations,
  type Held,
} from './generation-guard';
import type { KeyValueStore } from './kv';
import { dropModelLoaded, markModelLoaded } from './marks';
import {
  createMemoryWriter,
  emptyState,
  FOLDER_KEY,
  parseRememberedFolder,
  parseRememberedState,
  readMemory,
  STATE_KEY,
  type RememberedFolder,
  type RememberedModel,
  type RememberedState,
  type TabDisplay,
} from './memory';
import {
  closeNotice,
  modelNotices,
  showNotice,
  withModelNotices,
  type NoticeKind,
} from './notices';
import { own, withOwn } from './own';
import { keptSelection } from './reveal';
import { createSignalCollector, type SignalCollector } from './signals';
import {
  createAppStore,
  RIGHT_PANEL_WIDTH,
  clampPanelWidth,
  type AppState,
  type AppStore,
} from './store';
import { defaultTab, isTab, layoutDisplay, modelLabel } from './tabs';
import { formatAddress, parseAddress, type Address } from './url';

/** How long a failed read waits before its one more try (FR-07). */
export const RETRY_DELAY = 300;

/** The file layer the controller calls; `src/fs/` by default (plan 2장 2). */
export interface ControllerFiles {
  isSupported(win: HostWindow): boolean;
  pickFolder(win: HostWindow): Promise<FileSystemDirectoryHandle | null>;
  folderFromDrop(
    items: ArrayLike<DataTransferItem>,
  ): Promise<FileSystemDirectoryHandle | 'not-folder'>;
  queryReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  requestReadAccess(handle: FileSystemHandle): Promise<ReadAccess>;
  getOpfsRoot(): Promise<FileSystemDirectoryHandle>;
  openOpfs(name: string): Promise<FileSystemDirectoryHandle>;
  copyExample(
    files: Readonly<Record<string, string>>,
    opfsRoot: FileSystemDirectoryHandle,
  ): Promise<FileSystemDirectoryHandle>;
  probeRoot(root: FileSystemDirectoryHandle): Promise<RootState>;
  fsFor(root: FileSystemDirectoryHandle): FileSystemAdapter;
  watch(
    root: FileSystemDirectoryHandle,
    onSignal: () => void,
    deps: WatchDeps,
  ): () => void;
  sameFolder(a: FileSystemHandle, b: FileSystemHandle): Promise<boolean>;
}

const defaultFiles: ControllerFiles = {
  isSupported,
  pickFolder,
  folderFromDrop,
  queryReadAccess,
  requestReadAccess,
  getOpfsRoot: () => getOpfsRoot(),
  openOpfs: (name) => openOpfs(name),
  copyExample,
  probeRoot,
  fsFor: createHandleFileSystem,
  watch: watchFolder,
  sameFolder,
};

/** What the controller reads and writes of the address bar (FR-09). */
export interface AddressWindow {
  readonly location: { readonly hash: string };
  readonly history: {
    replaceState(data: unknown, unused: string, url: string): void;
  };
}

export interface ControllerDeps {
  /** Where the memory is kept (appendix C). */
  kv: KeyValueStore;
  win: HostWindow & Listenable & AddressWindow;
  doc: VisibleDocument;
  clock: Clock;
  /** Resolves once the canvas has drawn two frames. */
  frames(): Promise<void>;
  files?: Partial<ControllerFiles>;
  /** The example as `example-shop.json` gives it (FR-04). */
  fetchExample?(): Promise<Record<string, string>>;
}

export interface Controller {
  readonly store: AppStore;
  /** Opens the remembered folder, if any (FR-03 "시작할 때"). */
  start(): Promise<void>;
  /** Opens the OPFS folder `name` (appendix F; tests make the folder). */
  openOpfsFolder(name: string): Promise<void>;
  /** Resolves when the current generation is idle (FR-18, appendix I.1). */
  whenIdle(): Promise<void>;
  /** Stops watching, removes every listener and drops every timer. */
  dispose(): void;
}

async function fetchExampleJson(): Promise<Record<string, string>> {
  const response = await fetch('./example-shop.json');
  if (!response.ok) {
    throw new Error(`Cannot read the example: HTTP ${response.status}`);
  }
  return (await response.json()) as Record<string, string>;
}

/** The second frame from now (the canvas has drawn what was set before). */
function browserFrames(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export const defaultControllerFrames = browserFrames;
export const defaultFetchExample = fetchExampleJson;

/** Work dropped because a newer folder or model was chosen meanwhile. */
class Stale extends Error {}

/** The folder is gone or no longer readable (FR-07 "폴더를 잃음"). */
class Lost extends Error {
  constructor(readonly state: Exclude<RootState, 'alive'>) {
    super(state);
  }
}

const isNotAllowed = (error: unknown) =>
  error instanceof DOMException && error.name === 'NotAllowedError';

const reason = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A model read: the folder's model list and the chosen model with its issues. */
interface ModelRead {
  found: FoundModels;
  dir: string;
  model: ReadonlyModel;
  issues: Issue[];
}

/** The opened folder and what runs on it. */
interface Session {
  readonly held: Held;
  readonly root: FileSystemDirectoryHandle;
  readonly fs: FileSystemAdapter;
  readonly folder: RememberedFolder;
  memory: RememberedState;
  found?: FoundModels;
  /** What the last read gave, to tell a reload that changed nothing (FR-07). */
  lastRead?: string;
  stopWatch?: () => void;
  /** Watching has begun and has not yet held: its first signal is still to come (FR-07). */
  watchStarting?: boolean;
  collector?: SignalCollector;
  /** Notice kinds the user closed while this folder is open. */
  closed: Set<NoticeKind>;
}

interface Task {
  held: Held;
}

/** The issues of a model read (FR-06): `loadModel`'s, `validateModel`'s, then `P02` in its folder. */
function modelIssues(
  loaded: Awaited<ReturnType<typeof loadModel>>,
  found: FoundModels,
  dir: string,
): Issue[] {
  const prefix = dir === '' ? '' : `${dir}/`;
  return [
    ...loaded.issues,
    ...validateModel(loaded.model, loaded.positions),
    ...found.issues.filter((issue) => issue.file.startsWith(prefix)),
  ];
}

const countIssues = (issues: readonly Issue[]) => ({
  errors: issues.filter((issue) => issue.severity === 'error').length,
  warnings: issues.filter((issue) => issue.severity === 'warning').length,
});

const readKey = (read: ModelRead) =>
  JSON.stringify([read.found.models, read.dir, read.model, read.issues]);

/** Whether the schema filter `filter` still picks something this model can show (FR-07). */
function isFilter(model: ReadonlyModel, filter: string | null): boolean {
  const schemas = model.entities.map((entity) => entity.data.physical?.schema);
  if (filter === null) return schemas.includes(undefined);
  return (
    schemas.includes(filter) ||
    (model.manifest?.data.schemas ?? []).some(
      (schema) => schema.name === filter,
    )
  );
}

/** The tabs, display and filter of a model as remembered, less what is no longer there (FR-08). */
function restoreView(
  model: ReadonlyModel,
  entry: RememberedModel | undefined,
): Pick<
  AppState,
  'tabs' | 'activeTab' | 'display' | 'names' | 'level' | 'schemaFilter'
> {
  const tabs = [...new Set(entry?.tabs ?? [])].filter((tab) =>
    isTab(model, tab),
  );
  if (tabs.length === 0) tabs.push(defaultTab(model));
  const activeTab =
    entry?.activeTab !== undefined && tabs.includes(entry.activeTab)
      ? entry.activeTab
      : tabs[0];
  let display: Record<string, Required<TabDisplay>> = {};
  for (const tab of tabs) {
    display = withOwn(display, tab, {
      ...layoutDisplay(model, tab),
      ...own(entry?.display, tab),
    });
  }
  const shown = own(display, activeTab)!;
  const filter = entry?.schemaFilter;
  return {
    tabs,
    activeTab,
    display,
    names: shown.names,
    level: shown.level,
    schemaFilter:
      filter !== undefined && isFilter(model, filter) ? filter : undefined,
  };
}

/** The view kept over a reload that changed the model: what is gone is let go (FR-07 "남는 것"). */
function keepView(
  state: AppState,
  model: ReadonlyModel,
): Pick<
  AppState,
  | 'tabs'
  | 'activeTab'
  | 'display'
  | 'names'
  | 'level'
  | 'schemaFilter'
  | 'selection'
> {
  const tabs = state.tabs.filter((tab) => isTab(model, tab));
  let activeTab = state.activeTab;
  if (activeTab === null || !tabs.includes(activeTab)) {
    const at = activeTab === null ? -1 : state.tabs.indexOf(activeTab);
    const left = state.tabs
      .slice(0, Math.max(0, at))
      .reverse()
      .find((tab) => tabs.includes(tab));
    activeTab = left ?? defaultTab(model);
    if (!tabs.includes(activeTab)) tabs.push(activeTab);
  }
  let display: Record<string, Required<TabDisplay>> = {};
  for (const tab of tabs) {
    display = withOwn(
      display,
      tab,
      own(state.display, tab) ?? layoutDisplay(model, tab),
    );
  }
  const schemaFilter =
    state.schemaFilter !== undefined && isFilter(model, state.schemaFilter)
      ? state.schemaFilter
      : undefined;
  const { names, level } = own(display, activeTab)!;
  return {
    tabs,
    activeTab,
    display,
    names,
    level,
    schemaFilter,
    // An entity gone, or no longer drawn in the open tab, is let go (FR-07, FR-12).
    selection: keptSelection(model, {
      activeTab,
      names,
      schemaFilter,
      selection: state.selection,
    }),
  };
}

/** The state of an app with no folder's model in it (FR-08 "state를 지우고"). */
const clearedModel = (): Partial<AppState> => ({
  models: [],
  model: null,
  switching: null,
  loaded: null,
  tabs: [],
  activeTab: null,
  display: {},
  selection: null,
  focus: null,
  query: '',
  names: 'logical',
  level: 'attribute',
  schemaFilter: undefined,
  revision: 0,
  reloads: 0,
  issues: { errors: 0, warnings: 0 },
  notices: [],
  watch: 'off',
  folderLost: false,
});

/**
 * The app's controller (plan 2장 2): it opens folders, reads and switches
 * models, reloads on change signals, keeps the memory and answers
 * `whenIdle()`. Every write after an await goes through the generations
 * (FR-08, appendix I): work of an older folder or model is dropped.
 */
export function createController(deps: ControllerDeps): Controller {
  const files: ControllerFiles = { ...defaultFiles, ...deps.files };
  const { clock, kv } = deps;
  const fetchExample = deps.fetchExample ?? fetchExampleJson;

  let session: Session | null = null;
  // The folder just left by `beginFolder`, for the open that began it (P-08).
  let outgoing:
    { folder: RememberedFolder; memory: RememberedState } | undefined;
  let disposed = false;
  let changes = 0;
  let lastMemoryKey: string | undefined;
  const tasks = new Set<Task>();
  // The address read before a model is shown: the first folder opened uses
  // it, and it stays until a model of that folder shows (FR-09). `folder` is
  // the folder generation that took it, `null` until one does.
  let kept: { hash: string; folder: number | null } | null = {
    hash: deps.win.location.hash,
    folder: null,
  };
  // The model being switched to and the address that asked for it (FR-09):
  // whichever read shows that model first applies the address.
  let choice: { model: number; dir: string; address?: Address } | null = null;
  const retries = new Map<number, { held: Held; resolve: () => void }>();
  let waiters: (() => void)[] = [];

  function notify(): void {
    const woken = waiters;
    waiters = [];
    for (const wake of woken) wake();
  }

  const gens: Generations = createGenerations((held) => {
    store.setState({ generation: { ...held } });
    notify();
  });

  const store = createAppStore({
    win: deps.win,
    files,
    onFolderGranted: (handle) => {
      if (disposed) return;
      void openRoot(
        handle,
        { kind: 'picked', name: handle.name, handle },
        'keep',
      );
    },
    onNoticeClosed: (kind) => session?.closed.add(kind),
    // Called with `void` from the screen: none of them rejects.
    actions: {
      openFolder: settled(() => openFolder()),
      openExample: settled(() => openExample()),
      openDropped: settled((items: ArrayLike<DataTransferItem>) =>
        openDropped(items),
      ),
      selectModel: settled((dir: string) => selectModel(dir)),
      reopenLost: settled(() => reopenLost()),
      reread: settled(() => {
        session?.collector?.signal();
        return Promise.resolve();
      }),
    },
  });

  const memoryWriter = createMemoryWriter({
    kv,
    clock,
    folderGeneration: () => gens.current().folder,
    read: () =>
      session === null
        ? undefined
        : { folder: session.folder, state: session.memory },
    onSettled: notify,
  });

  const unsubscribe = store.subscribe(() => {
    changes += 1;
    remember();
    writeAddress();
  });

  /** Writes the open model, tab and selection into the address (FR-09 "쓰기"). */
  function writeAddress(): void {
    if (session === null || disposed) return;
    const { model, activeTab, selection, loaded } = store.getState();
    if (model === null || activeTab === null || loaded === null) return;
    const hash = formatAddress(model, activeTab, selection?.entity);
    if (deps.win.location.hash !== hash) {
      deps.win.history.replaceState(null, '', hash);
    }
  }

  /**
   * Applies the address to the model just shown (FR-09 "읽기"): its tab, its
   * entity revealed at zoom 1, and the band for what it names that is not
   * there (the first of model, area, entity. P-20).
   */
  function applyAddress(
    address: Address | undefined,
    missing: 'model' | 'area' | 'entity' | undefined,
  ): void {
    const state = store.getState();
    const model = state.loaded?.model;
    let wrong = missing;
    if (address !== undefined && model !== undefined) {
      let given = address.tab;
      if (given !== undefined && !isTab(model, given)) {
        wrong ??= 'area';
        given = undefined;
      }
      const entity = address.entity;
      if (
        entity !== undefined &&
        model.entities.some((item) => item.data.id === entity)
      ) {
        state.revealEntity(entity, { tab: given, fromAddress: true });
      } else {
        if (entity !== undefined) wrong ??= 'entity';
        if (given !== undefined) state.openTab(given);
        // An address naming no entity there selects none (appendix B).
        if (store.getState().selection !== null) {
          store.setState({ selection: null });
        }
      }
    }
    if (wrong !== undefined) {
      store.setState({
        notices: showNotice(store.getState().notices, {
          kind: 'url',
          target: wrong,
        }),
      });
    }
    writeAddress();
  }

  /** The address as read: the model it names if the folder has it, else the band's target (FR-09). */
  function readAddress(
    hash: string,
    models: readonly string[],
  ): { address?: Address; missing?: 'model' } {
    const parsed = parseAddress(hash);
    if (parsed.kind === 'none') return {};
    if (parsed.kind === 'wrong' || !models.includes(parsed.address.model)) {
      return { missing: 'model' };
    }
    return { address: parsed.address };
  }

  /** A `hashchange` (FR-09): kept until a folder opens, else applied to it. */
  function onHashChange(): void {
    if (disposed) return;
    const hash = deps.win.location.hash;
    const s = session;
    const state = store.getState();
    if (s === null) {
      kept = { hash, folder: null };
      return;
    }
    if (s.found === undefined || state.loaded === null) {
      // No model shown yet (being read, none, unreadable): kept until one is.
      kept = { hash, folder: s.held.folder };
      return;
    }
    const { address, missing } = readAddress(hash, s.found.models);
    if (address !== undefined && address.model !== state.model) {
      const shown = address;
      void settled(() => selectModel(shown.model, shown))();
      return;
    }
    if (address !== undefined && state.switching !== null) {
      // The newer choice is the model shown: the switch under way is dropped (decision 28).
      gens.nextModel();
      choice = null;
      store.setState({ switching: null });
    }
    applyAddress(address, missing);
  }

  deps.win.addEventListener('hashchange', onHashChange);

  /**
   * Applies an address that came while no model was shown, once one is
   * (FR-09): to the model shown, or by switching to the model it names.
   * Returns whether there was one.
   */
  function applyKeptAddress(found: FoundModels): boolean {
    if (kept === null) return false;
    const { hash } = kept;
    kept = null;
    const { address, missing } = readAddress(hash, found.models);
    if (address !== undefined && address.model !== store.getState().model) {
      const named = address;
      void settled(() => selectModel(named.model, named))();
      return true;
    }
    applyAddress(address, missing);
    return true;
  }

  /** Puts the open model's view into the memory and writes it when it changed (FR-08). */
  function remember(): void {
    const s = session;
    if (s === null || disposed || store.getState().status === 'loading') return;
    const state = store.getState();
    const memory = s.memory;
    if (state.model !== null) {
      memory.lastModel = state.model;
      if (state.loaded !== null) {
        const entry: RememberedModel = {
          tabs: [...state.tabs],
          display: structuredClone(state.display),
        };
        const name = own(memory.models, state.model)?.name;
        if (name !== undefined) entry.name = name;
        if (state.activeTab !== null) entry.activeTab = state.activeTab;
        if (state.schemaFilter !== undefined) {
          entry.schemaFilter = state.schemaFilter;
        }
        memory.models = withOwn(memory.models, state.model, entry);
      }
    }
    memory.rightPanelWidth = state.rightPanelWidth;
    const key = JSON.stringify([s.folder.kind, s.folder.name, memory]);
    if (key === lastMemoryKey) return;
    lastMemoryKey = key;
    memoryWriter.schedule(s.held.folder);
  }

  /** Runs `work` as a piece of the generations `held` (whenIdle waits for current ones). */
  function track<T>(held: Held, work: (task: Task) => Promise<T>): Promise<T> {
    const task: Task = { held };
    tasks.add(task);
    notify();
    return work(task).finally(() => {
      tasks.delete(task);
      notify();
    });
  }

  /** Throws `Stale` when `held` is no longer current. */
  function check(held: Held): void {
    if (!gens.isCurrent(held)) throw new Stale();
  }

  /**
   * Runs `write` only while `held` is current (FR-08, appendix I.1 "적기
   * 전"): the one way work touches the state, the bands, the address or the
   * session after an await, catch branches included. Returns whether it ran.
   */
  function commit(held: Held, write: () => void): boolean {
    if (disposed || !gens.isCurrent(held)) return false;
    write();
    return true;
  }

  /** Waits `ms`; the wait ends early when the folder changes (then `Stale`). */
  function wait(held: Held, ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const id = clock.setTimeout(() => {
        retries.delete(id);
        resolve();
      }, ms);
      retries.set(id, { held, resolve });
    }).then(() => check(held));
  }

  function clearRetries(): void {
    for (const [id, { resolve }] of retries) {
      clock.clearTimeout(id);
      resolve();
    }
    retries.clear();
  }

  async function probe(s: Session): Promise<RootState> {
    try {
      return await files.probeRoot(s.root);
    } catch {
      return 'denied';
    }
  }

  /**
   * Runs a read, and once more 300 ms later when it fails (FR-07). A refused
   * permission is the folder lost, at once; so is a failure on a folder no
   * longer there.
   */
  async function attempt<T>(
    held: Held,
    s: Session,
    read: () => Promise<T>,
  ): Promise<T> {
    for (let tries = 1; ; tries += 1) {
      try {
        return await read();
      } catch (error) {
        if (error instanceof Stale || error instanceof Lost) throw error;
        check(held);
        if (isNotAllowed(error)) throw new Lost('denied');
        const state = await probe(s);
        check(held);
        if (state !== 'alive') throw new Lost(state);
        if (tries === 2) throw error;
        await wait(held, RETRY_DELAY);
      }
    }
  }

  async function readModel(
    s: Session,
    found: FoundModels,
    dir: string,
  ): Promise<ModelRead> {
    const loaded = await loadModel(s.fs, dir);
    return {
      found,
      dir,
      model: loaded.model,
      issues: modelIssues(loaded, found, dir),
    };
  }

  /** Stops what runs on the folder: watching, gathering, retries. */
  function stopWatching(s: Session): void {
    s.stopWatch?.();
    s.stopWatch = undefined;
    s.collector?.stop();
    s.collector = undefined;
    s.watchStarting = false;
    clearRetries();
  }

  /** Watches the opened folder and gathers its signals into reloads (FR-07). */
  function startWatching(s: Session): void {
    if (s.stopWatch !== undefined || disposed) return;
    const collector = createSignalCollector({
      clock,
      doc: deps.doc,
      win: deps.win,
      reload,
    });
    s.collector = collector;
    s.watchStarting = true;
    s.stopWatch = files.watch(
      s.root,
      () => {
        // A signal of an older folder is no signal (appendix I.1).
        if (session === s && gens.isCurrentFolder(s.held)) collector.signal();
      },
      {
        clock,
        doc: deps.doc,
        onKind: (watch) => {
          if (session === s && gens.isCurrentFolder(s.held)) {
            store.setState({ watch });
          }
        },
        onReady: () => {
          s.watchStarting = false;
          notify();
        },
        onLost: () => {
          if (session === s && gens.isCurrentFolder(s.held)) folderLost(s);
        },
      },
    );
  }

  /** Keeps the last model on screen and says the folder cannot be read (FR-07). */
  function folderLost(s: Session): void {
    stopWatching(s);
    store.setState({
      watch: 'off',
      switching: null,
      folderLost: true,
      notices: showNotice(store.getState().notices, { kind: 'folder-lost' }),
    });
  }

  /** Back to the start screen: the folder could not be read when opened (P-09). */
  function lostOnOpen(s: Session, state: Exclude<RootState, 'alive'>): void {
    stopWatching(s);
    session = null;
    memoryWriter.discard();
    store.setState({
      ...clearedModel(),
      status: 'start',
      folder: null,
      remembered:
        s.folder.kind === 'picked'
          ? {
              name: s.folder.name,
              handle: s.folder.handle,
              access: state === 'denied' ? 'denied' : 'missing',
            }
          : null,
    });
  }

  /** The model list with the names known of each model (decision 12). */
  function modelList(s: Session, found: FoundModels) {
    return found.models.map((dir) => {
      const name = own(s.memory.models, dir)?.name;
      return name === undefined ? { dir } : { dir, name };
    });
  }

  /** The model's name as read, if it has one. */
  function nameOf(read: ModelRead): string | undefined {
    const name = read.model.manifest?.data.name;
    return typeof name === 'string' ? name : undefined;
  }

  /** Learns the model's name for the model list (decision 12). */
  function learnName(s: Session, read: ModelRead): void {
    const name = nameOf(read);
    if (name === undefined) return;
    const entry = own(s.memory.models, read.dir) ?? { tabs: [] };
    s.memory.models = withOwn<RememberedModel>(s.memory.models, read.dir, {
      ...entry,
      name,
    });
  }

  /** Shows a model just chosen, with its remembered view (FR-06, FR-08). */
  function showModel(
    s: Session,
    read: ModelRead,
    extra: Partial<AppState> = {},
  ) {
    learnName(s, read);
    s.found = read.found;
    s.lastRead = readKey(read);
    const notices = withModelNotices(
      closeNotice(store.getState().notices, 'reload-error'),
      modelNotices(read.model, s.closed),
    );
    store.setState({
      status: read.model.manifest === undefined ? 'model-error' : 'ready',
      models: modelList(s, read.found),
      model: read.dir,
      switching: null,
      loaded: { model: read.model, issues: read.issues },
      selection: null,
      focus: null,
      issues: countIssues(read.issues),
      ...restoreView(read.model, own(s.memory.models, read.dir)),
      ...extra,
      notices: extra.notices ?? notices,
    });
    markShown();
  }

  /** The first-screen marks follow what the state now shows (P-45). */
  function markShown(): void {
    if (store.getState().status === 'ready') markModelLoaded();
    else dropModelLoaded();
  }

  /** Begins a new folder: the generations rise and what ran on the old one stops (FR-08). */
  function beginFolder(folder: {
    kind: 'picked' | 'opfs';
    name: string;
  }): Held {
    const held = gens.nextFolder();
    // An address another folder took is not this one's (FR-09).
    if (kept !== null) {
      if (kept.folder === null) kept = { ...kept, folder: held.folder };
      else kept = null;
    }
    choice = null;
    if (session !== null) {
      stopWatching(session);
      // What it holds in memory, written or not: the same folder reopened keeps it (P-08).
      outgoing = { folder: session.folder, memory: session.memory };
    } else {
      outgoing = undefined;
    }
    session = null;
    memoryWriter.discard();
    lastMemoryKey = undefined;
    store.setState({
      ...clearedModel(),
      status: 'loading',
      folder: { kind: folder.kind, name: folder.name },
      remembered: null,
      dropRefused: false,
      exampleError: null,
    });
    return held;
  }

  /** Whether two remembered folders are the same folder. */
  async function isSame(
    before: RememberedFolder,
    folder: RememberedFolder,
  ): Promise<boolean> {
    if (before.kind !== folder.kind) return false;
    if (before.kind === 'opfs' || folder.kind === 'opfs') {
      return before.name === folder.name;
    }
    try {
      return await files.sameFolder(before.handle, folder.handle);
    } catch {
      return false;
    }
  }

  /** Whether `folder` is the remembered one, whose memory carries over (P-08). */
  async function isRemembered(folder: RememberedFolder): Promise<boolean> {
    const before = parseRememberedFolder(await readMemory(kv, FOLDER_KEY));
    return before !== undefined && (await isSame(before, folder));
  }

  /**
   * Opens a folder whose handle is in hand. `keep` carries the memory over,
   * `same` only when it is the remembered folder, `reset` never (P-08).
   */
  function openRoot(
    root: FileSystemDirectoryHandle,
    folder: RememberedFolder,
    memory: 'keep' | 'same' | 'reset',
    started?: Held,
  ): Promise<void> {
    const held = started ?? beginFolder(folder);
    const left = outgoing;
    outgoing = undefined;
    return track(held, () => loadFolder(held, root, folder, memory, left));
  }

  async function loadFolder(
    held: Held,
    root: FileSystemDirectoryHandle,
    folder: RememberedFolder,
    keep: 'keep' | 'same' | 'reset',
    left?: { folder: RememberedFolder; memory: RememberedState },
  ): Promise<void> {
    try {
      // The folder left open just now, if it is this one: its memory in hand
      // is newer than any write still waiting (P-08).
      const reopened =
        keep !== 'reset' &&
        left !== undefined &&
        (await isSame(left.folder, folder));
      check(held);
      const carried =
        reopened ||
        keep === 'keep' ||
        (keep === 'same' && (await isRemembered(folder)));
      check(held);
      const remembered = reopened
        ? structuredClone(left.memory)
        : carried
          ? parseRememberedState(await readMemory(kv, STATE_KEY))
          : undefined;
      check(held);
      const s: Session = {
        held,
        root,
        fs: files.fsFor(root),
        folder,
        memory: remembered ?? emptyState(),
        closed: new Set(),
      };
      const begun = commit(held, () => {
        session = s;
        store.setState({
          rightPanelWidth: clampPanelWidth(
            s.memory.rightPanelWidth ?? RIGHT_PANEL_WIDTH,
          ),
        });
      });
      if (begun) await openModels(held, s);
    } catch (error) {
      // Never thrown on: `onFolderGranted` calls this with `void` (FR-07).
      failed(held, error);
    }
  }

  /** An unforeseen failure of the current work: shown as the reload band, never thrown (FR-07). */
  function failed(held: Held, error: unknown): void {
    if (error instanceof Stale) return;
    commit(held, () => {
      store.setState({
        ...(store.getState().status === 'loading'
          ? { status: 'model-error' as const }
          : {}),
        notices: showNotice(store.getState().notices, {
          kind: 'reload-error',
          reason: reason(error),
        }),
      });
      if (store.getState().status === 'model-error') dropModelLoaded();
    });
  }

  /**
   * `action` as the screen calls it, with `void`: it never rejects. Its
   * failure belongs to the generations once its synchronous part has run (a
   * folder it began is its own); a newer choice drops it.
   */
  function settled<A extends unknown[]>(
    action: (...args: A) => Promise<void>,
  ): (...args: A) => Promise<void> {
    return (...args) => {
      let running: Promise<void>;
      try {
        running = action(...args);
      } catch (error) {
        running = Promise.reject(error);
      }
      const held = gens.current();
      return running.catch((error: unknown) => failed(held, error));
    };
  }

  /** Finds the models and reads the chosen one (FR-03 "연 뒤", FR-06). */
  async function openModels(held: Held, s: Session): Promise<void> {
    let found: FoundModels;
    let read: ModelRead | undefined;
    let address: Address | undefined;
    let missing: 'model' | undefined;
    try {
      found = await attempt(held, s, () => findModels(s.fs, ''));
      if (found.models.length === 0) {
        const state = await probe(s);
        if (state !== 'alive') throw new Lost(state);
        commit(held, () => {
          s.found = found;
          s.lastRead = JSON.stringify([found.models]);
          store.setState({ status: 'no-model' });
          remember();
          startWatching(s);
        });
        return;
      }
      // Read, not taken: it stays until a model shows (FR-09).
      const chosen = commit(held, () => {
        const from = kept === null ? {} : readAddress(kept.hash, found.models);
        address = from.address;
        missing = from.missing;
      });
      if (!chosen) return;
      const last = s.memory.lastModel;
      const dir =
        address?.model ??
        (last !== undefined && found.models.includes(last)
          ? last
          : found.models[0]);
      commit(held, () =>
        store.setState({ models: modelList(s, found), model: dir }),
      );
      try {
        read = await attempt(held, s, () => readModel(s, found, dir));
      } catch (error) {
        if (error instanceof Stale || error instanceof Lost) throw error;
        // P-11: the model could not be read; watching may bring it back.
        commit(held, () => {
          s.found = found;
          openFailed(error);
          startWatching(s);
        });
        return;
      }
    } catch (error) {
      if (error instanceof Stale) return;
      if (error instanceof Lost) {
        const { state } = error;
        commit(held, () => lostOnOpen(s, state));
        return;
      }
      // P-11, P-16: the folder is there but could not be read; the next signal tries again.
      commit(held, () => {
        openFailed(error);
        startWatching(s);
      });
      return;
    }
    const shown = read;
    commit(held, () => {
      showModel(s, shown);
      if (!applyKeptAddress(shown.found)) applyAddress(address, missing);
      startWatching(s);
    });
  }

  /** The folder was opened but its model could not be read (P-11, P-16). */
  function openFailed(error: unknown): void {
    store.setState({
      status: 'model-error',
      notices: showNotice(store.getState().notices, {
        kind: 'reload-error',
        reason: reason(error),
      }),
    });
    dropModelLoaded();
  }

  async function openFolder(): Promise<void> {
    // The picker is asked for before any await: it needs the click's activation.
    const picking = files.pickFolder(deps.win);
    const handle = await picking.catch(() => null);
    if (handle === null || disposed) return;
    await openRoot(
      handle,
      { kind: 'picked', name: handle.name, handle },
      'same',
    );
  }

  async function openDropped(
    items: ArrayLike<DataTransferItem>,
  ): Promise<void> {
    // Asked within the drop event: the items stop answering once it ends.
    const dropping = files.folderFromDrop(items);
    const held = gens.current();
    const handle = await dropping.catch((): 'not-folder' => 'not-folder');
    // Something opened meanwhile wins (decision 28).
    if (disposed || !gens.isCurrent(held)) return;
    if (handle === 'not-folder') {
      commit(held, () => {
        if (store.getState().status === 'start') {
          store.setState({ dropRefused: true });
        }
      });
      return;
    }
    await openRoot(
      handle,
      { kind: 'picked', name: handle.name, handle },
      'same',
    );
  }

  async function openExample(): Promise<void> {
    const folder: RememberedFolder = { kind: 'opfs', name: EXAMPLE_FOLDER };
    // The generation rises before copying (FR-08): the copy is this open's work.
    const held = beginFolder(folder);
    await track(held, async () => {
      let root: FileSystemDirectoryHandle;
      try {
        const json = await fetchExample();
        check(held);
        const opfs = await files.getOpfsRoot();
        check(held);
        root = await files.copyExample(json, opfs);
        check(held);
      } catch (error) {
        // Back to the start screen with the reason (P-15).
        commit(held, () =>
          store.setState({
            ...clearedModel(),
            status: 'start',
            folder: null,
            exampleError: reason(error),
          }),
        );
        return;
      }
      await loadFolder(held, root, folder, 'reset');
    });
  }

  async function openOpfsFolder(name: string): Promise<void> {
    const held = gens.current();
    const root = await files.openOpfs(name);
    // Something opened meanwhile wins (decision 28).
    if (disposed || !gens.isCurrent(held)) return;
    await openRoot(root, { kind: 'opfs', name }, 'same');
  }

  async function reopenLost(): Promise<void> {
    const s = session;
    if (s === null) return;
    if (s.folder.kind === 'picked') {
      // Asked before any await: it needs the click's activation (FR-03).
      const asking = files.requestReadAccess(s.folder.handle);
      const access = await asking.catch((): ReadAccess => 'denied');
      if (access !== 'granted' || session !== s) return;
      await openRoot(s.folder.handle, s.folder, 'keep');
      return;
    }
    let root: FileSystemDirectoryHandle;
    try {
      root = await files.openOpfs(s.folder.name);
    } catch {
      // Still not there: the band stays (FR-07).
      return;
    }
    if (session !== s) return;
    await openRoot(root, s.folder, 'keep');
  }

  async function selectModel(dir: string, address?: Address): Promise<void> {
    const s = session;
    if (s === null || s.found === undefined || !s.found.models.includes(dir)) {
      return;
    }
    const found = s.found;
    const held = gens.nextModel();
    choice = { model: held.model, dir, address };
    store.setState({ switching: dir });
    await track(held, async () => {
      let read: ModelRead;
      try {
        read = await attempt(held, s, () => readModel(s, found, dir));
        check(held);
      } catch (error) {
        if (error instanceof Stale) return;
        if (error instanceof Lost) {
          commit(held, () => folderLost(s));
          return;
        }
        commit(held, () =>
          store.setState({
            switching: null,
            notices: showNotice(store.getState().notices, {
              kind: 'reload-error',
              reason: reason(error),
            }),
          }),
        );
        return;
      }
      commit(held, () => {
        choice = null;
        showModel(s, read);
        if (address !== undefined) applyAddress(address, undefined);
      });
    });
  }

  /** One reload of the opened folder (FR-07); the collector never overlaps two. */
  function reload(): Promise<void> {
    const s = session;
    const held = gens.current();
    if (s === null || !gens.isCurrentFolder(s.held)) return Promise.resolve();
    return track(held, (task) => reloadFolder(s, task));
  }

  async function reloadFolder(s: Session, task: Task): Promise<void> {
    const held = task.held;
    let result:
      { found: FoundModels; read?: ModelRead; chosen?: string } | undefined;
    try {
      result = await attempt(held, s, async () => {
        const first = await probe(s);
        check(held);
        if (first !== 'alive') throw new Lost(first);
        const found = await findModels(s.fs, '');
        check(held);
        // The model being switched to, else the one shown, else the first (FR-06).
        const { switching, model } = store.getState();
        let read: ModelRead | undefined;
        let chosen: string | undefined;
        if (found.models.length > 0) {
          chosen = [switching, model].find(
            (dir): dir is string => dir !== null && found.models.includes(dir),
          );
          chosen ??= found.models[0];
          read = await readModel(s, found, chosen);
          check(held);
        }
        // Read again before writing: a folder gone meanwhile reads as empty (FR-07).
        const second = await probe(s);
        check(held);
        if (second !== 'alive') throw new Lost(second);
        return { found, read, chosen };
      });
    } catch (error) {
      if (dropped(s, held)) return;
      if (error instanceof Lost) {
        commit(held, () => folderLost(s));
        return;
      }
      commit(held, () =>
        store.setState({
          notices: showNotice(store.getState().notices, {
            kind: 'reload-error',
            reason: reason(error),
          }),
        }),
      );
      return;
    }
    // Checked right before writing (FR-08): microtasks have run since the last check.
    if (dropped(s, held)) return;
    const read = result;
    commit(held, () => applyReload(s, task, read));
  }

  /** Whether a reload holding `held` is overtaken; one dropped for a newer model counts as a signal (FR-08). */
  function dropped(s: Session, held: Held): boolean {
    const standing = gens.standing(held);
    if (standing === 'folder-changed') return true;
    if (standing === 'model-changed') {
      s.collector?.signal();
      return true;
    }
    return false;
  }

  function applyReload(
    s: Session,
    task: Task,
    result: { found: FoundModels; read?: ModelRead; chosen?: string },
  ): void {
    const state = store.getState();
    const reloads = state.reloads + 1;
    const notices = closeNotice(state.notices, 'reload-error');
    const { found, read } = result;
    if (state.switching !== null && read?.dir !== state.switching) {
      // The model being switched to is gone: that switch is dropped (FR-08).
      task.held = gens.nextModel();
      choice = null;
      store.setState({ switching: null });
    }
    if (read === undefined) {
      // The folder is there and holds no model (FR-07).
      const key = JSON.stringify([found.models]);
      if (key === s.lastRead) {
        store.setState({ reloads, notices });
        return;
      }
      s.found = found;
      s.lastRead = key;
      store.setState({
        ...clearedModel(),
        status: 'no-model',
        watch: state.watch,
        revision: state.revision + 1,
        reloads,
        notices: withModelNotices(notices, []),
      });
      dropModelLoaded();
      return;
    }
    if (read.dir === state.switching) {
      // The reload read the model being switched to, newer than the switch's
      // own read: the switch is dropped and this read is shown (FR-08), with
      // the address that chose it (FR-09).
      const asked =
        choice !== null &&
        choice.dir === read.dir &&
        choice.model === gens.current().model
          ? choice.address
          : undefined;
      choice = null;
      task.held = gens.nextModel();
      showModel(s, read, { reloads });
      if (asked !== undefined) applyAddress(asked, undefined);
      return;
    }
    if (read.dir !== state.model || state.loaded === null) {
      // Another model now, or one unreadable until now (P-11): it shows with
      // its remembered view and the generation of models rises (FR-08).
      task.held = gens.nextModel();
      // The model shown is no longer in the list: the switch and the shown
      // model are the first choices of the read (FR-07).
      const moved =
        state.model !== null && state.loaded !== null
          ? showNotice(notices, {
              kind: 'model-moved',
              from: state.model,
              to: modelLabel({
                dir: read.dir,
                name: nameOf(read) ?? own(s.memory.models, read.dir)?.name,
              }),
            })
          : notices;
      showModel(s, read, {
        revision: state.revision + 1,
        reloads,
        notices: withModelNotices(moved, modelNotices(read.model, s.closed)),
      });
      // The first model shown takes an address that came meanwhile (FR-09).
      if (state.loaded === null) applyKeptAddress(found);
      return;
    }
    const key = readKey(read);
    if (key === s.lastRead) {
      store.setState({ reloads, notices });
      return;
    }
    learnName(s, read);
    s.found = found;
    s.lastRead = key;
    store.setState({
      status: read.model.manifest === undefined ? 'model-error' : 'ready',
      models: modelList(s, found),
      loaded: { model: read.model, issues: read.issues },
      issues: countIssues(read.issues),
      ...keepView(state, read.model),
      revision: state.revision + 1,
      reloads,
      notices: withModelNotices(notices, modelNotices(read.model, s.closed)),
    });
    markShown();
  }

  async function start(): Promise<void> {
    if (store.getState().status !== 'start') return;
    const held = gens.current();
    await track(held, async () => {
      const folder = parseRememberedFolder(await readMemory(kv, FOLDER_KEY));
      if (folder === undefined || !gens.isCurrent(held) || disposed) return;
      if (folder.kind === 'opfs') {
        let root: FileSystemDirectoryHandle;
        try {
          root = await files.openOpfs(folder.name);
        } catch {
          return;
        }
        if (!gens.isCurrent(held) || disposed) return;
        await openRoot(root, folder, 'keep');
        return;
      }
      let access: ReadAccess;
      try {
        access = await files.queryReadAccess(folder.handle);
      } catch {
        access = 'denied';
      }
      if (!gens.isCurrent(held) || disposed) return;
      if (access === 'granted') {
        let state: RootState;
        try {
          state = await files.probeRoot(folder.handle);
        } catch {
          state = 'denied';
        }
        if (!gens.isCurrent(held) || disposed) return;
        if (state === 'alive') {
          await openRoot(folder.handle, folder, 'keep');
          return;
        }
        commit(held, () =>
          store.setState({
            remembered: {
              name: folder.name,
              handle: folder.handle,
              access: state === 'denied' ? 'denied' : 'missing',
            },
          }),
        );
        return;
      }
      commit(held, () =>
        store.setState({
          remembered: {
            name: folder.name,
            handle: folder.handle,
            access: access === 'prompt' ? 'prompt' : 'denied',
          },
        }),
      );
    });
  }

  /** Whether work of the current generations is under way or waiting (appendix I.1). */
  function busy(): boolean {
    for (const task of tasks) if (gens.isCurrent(task.held)) return true;
    return (
      (session?.collector?.pending() ?? false) ||
      session?.watchStarting === true ||
      [...retries.values()].some((retry) => gens.isCurrent(retry.held)) ||
      memoryWriter.busy()
    );
  }

  async function whenIdle(): Promise<void> {
    for (;;) {
      if (disposed) return;
      if (busy()) {
        await new Promise<void>((resolve) => waiters.push(resolve));
        continue;
      }
      const before = changes;
      const { folder, model } = gens.current();
      await deps.frames();
      const now = gens.current();
      if (
        !busy() &&
        changes === before &&
        now.folder === folder &&
        now.model === model
      ) {
        return;
      }
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    gens.close();
    if (session !== null) stopWatching(session);
    clearRetries();
    memoryWriter.stop();
    unsubscribe();
    deps.win.removeEventListener('hashchange', onHashChange);
    notify();
  }

  return { store, start, openOpfsFolder, whenIdle, dispose };
}
