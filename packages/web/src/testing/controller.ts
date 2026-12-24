import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import type { ReadAccess } from '../fs/open';
import type { WriteAccess } from '../fs/permission';
import type { RootState } from '../fs/probe';
import type { WatchDeps } from '../fs/watch';
import {
  createController,
  type Controller,
  type ControllerFiles,
} from '../state/controller';
import { createMemoryKeyValueStore, type KeyValueStore } from '../state/kv';
import type { AppStore } from '../state/store';
import { createFakeClock, type FakeClock } from './clock';
import {
  createFakeDocument,
  createFakeWindow,
  type FakeDocument,
  type FakeTarget,
} from './doc';
import { createFakeFrames, type FakeFrames } from './frames';

/** A folder handle standing for a memory adapter; only its name and identity matter. */
export function fakeHandle(name: string): FileSystemDirectoryHandle {
  const handle = {
    kind: 'directory' as const,
    name,
    isSameEntry: (other: unknown) => Promise.resolve(other === handle),
  };
  return handle as unknown as FileSystemDirectoryHandle;
}

/** One `watch` call of the controller, as the fake watcher saw it. */
export interface FakeWatch {
  root: FileSystemDirectoryHandle;
  /** Calls the controller's signal callback, as a change record would. */
  signal(): void;
  deps: WatchDeps;
  stopped: boolean;
}

export interface Harness {
  controller: Controller;
  store: AppStore;
  clock: FakeClock;
  doc: FakeDocument;
  win: FakeTarget & { isSecureContext: boolean; location: { hash: string } };
  /** Every address the controller wrote, in order. */
  replaced: string[];
  /** Puts `hash` in the address bar by hand and fires `hashchange`. */
  goTo(hash: string): void;
  frames: FakeFrames;
  kv: KeyValueStore;
  /** Every `put` the controller made, in order. */
  puts: { key: string; value: unknown }[];
  watches: FakeWatch[];
  /** The newest watcher of `root`. */
  watchOf(root: FileSystemDirectoryHandle): FakeWatch;
  /** The probe's answers, by handle (`alive` when not set). */
  probes: Map<FileSystemDirectoryHandle, RootState[] | RootState>;
  access: Map<FileSystemDirectoryHandle, ReadAccess>;
  /** What the write permission query answers, by handle (`granted` when not set; OPFS always `granted`). */
  writeAccess: Map<FileSystemDirectoryHandle, WriteAccess>;
  /** What a write permission request makes the permission, by handle (`granted` when not set). */
  writeAnswers: Map<FileSystemDirectoryHandle, WriteAccess>;
  /** The names of the folders a write permission request was made for, in order (pushed when called). */
  writeRequests: string[];
  opfs: Map<string, FileSystemDirectoryHandle>;
  adapters: Map<FileSystemDirectoryHandle, FileSystemAdapter>;
  /** What the next pick gives. */
  picks: (FileSystemDirectoryHandle | null)[];
  /** How many times the example was copied, and the adapter of each copy. */
  copies: FileSystemAdapter[];
  /** Opens `root` (a picked folder) and waits until idle. */
  openPicked(root: FileSystemDirectoryHandle): Promise<void>;
  /** Waits until idle, moving the clock on while timers wait. */
  settle(): Promise<void>;
  /** Disposes and checks that no timer and no listener is left (plan 2장 16). */
  tearDown(): void;
}

export interface HarnessOptions {
  kv?: KeyValueStore;
  manualFrames?: boolean;
  example?: Record<string, string>;
  /** Replaces the fetch of the example (one that rejects, say). */
  fetchExample?: () => Promise<Record<string, string>>;
  files?: Partial<ControllerFiles>;
  /** The address when the app starts. */
  hash?: string;
}

/** A new controller over fakes for each test (plan 2장 16). */
export function setUpController(options: HarnessOptions = {}): Harness {
  const clock = createFakeClock();
  const doc = createFakeDocument();
  const location = { hash: options.hash ?? '' };
  const replaced: string[] = [];
  const win = Object.assign(createFakeWindow(), {
    isSecureContext: true,
    location,
    history: {
      replaceState(_data: unknown, _unused: string, url: string) {
        location.hash = url;
        replaced.push(url);
      },
    },
  });
  const frames = createFakeFrames(options.manualFrames);
  const base = options.kv ?? createMemoryKeyValueStore();
  const puts: { key: string; value: unknown }[] = [];
  const kv: KeyValueStore = {
    get: (key) => base.get(key),
    put: (key, value) => {
      // A copy as JSON: what was put then, without the handle's methods.
      puts.push({ key, value: JSON.parse(JSON.stringify(value)) as unknown });
      return base.put(key, value);
    },
  };
  const watches: FakeWatch[] = [];
  const probes = new Map<FileSystemDirectoryHandle, RootState[] | RootState>();
  const access = new Map<FileSystemDirectoryHandle, ReadAccess>();
  const writeAccess = new Map<FileSystemDirectoryHandle, WriteAccess>();
  const writeAnswers = new Map<FileSystemDirectoryHandle, WriteAccess>();
  const writeRequests: string[] = [];
  const opfs = new Map<string, FileSystemDirectoryHandle>();
  const adapters = new Map<FileSystemDirectoryHandle, FileSystemAdapter>();
  const picks: (FileSystemDirectoryHandle | null)[] = [];
  const copies: FileSystemAdapter[] = [];

  const files: Partial<ControllerFiles> = {
    isSupported: () => true,
    pickFolder: () => Promise.resolve(picks.shift() ?? null),
    folderFromDrop: () => Promise.resolve('not-folder'),
    queryReadAccess: (handle) =>
      Promise.resolve(
        access.get(handle as FileSystemDirectoryHandle) ?? 'granted',
      ),
    requestReadAccess: (handle) =>
      Promise.resolve(
        access.get(handle as FileSystemDirectoryHandle) ?? 'granted',
      ),
    writePermission: (root, place) =>
      Promise.resolve(
        place?.opfs === true ? 'granted' : (writeAccess.get(root) ?? 'granted'),
      ),
    askWritePermission: (root, place) => {
      if (place?.opfs === true) return Promise.resolve('granted');
      // Pushed within the call: a test sees whether it left before any await.
      writeRequests.push(root.name);
      const answer = writeAnswers.get(root) ?? 'granted';
      writeAccess.set(root, answer);
      return Promise.resolve(answer);
    },
    getOpfsRoot: () => Promise.resolve(fakeHandle('')),
    openOpfs: (name) => {
      const found = opfs.get(name);
      return found === undefined
        ? Promise.reject(new DOMException('gone', 'NotFoundError'))
        : Promise.resolve(found);
    },
    copyExample: (json) => {
      const root = fakeHandle('example-shop');
      const fs = createMemoryFileSystem(json);
      adapters.set(root, fs);
      opfs.set('example-shop', root);
      copies.push(fs);
      return Promise.resolve(root);
    },
    probeRoot: (root) => {
      const answer = probes.get(root);
      if (Array.isArray(answer)) {
        return Promise.resolve(answer.length > 1 ? answer.shift()! : answer[0]);
      }
      return Promise.resolve(answer ?? 'alive');
    },
    fsFor: (root) => {
      const fs = adapters.get(root);
      if (fs === undefined) throw new Error(`No adapter for ${root.name}`);
      return fs;
    },
    watch: (root, onSignal, deps) => {
      const watch: FakeWatch = {
        root,
        signal: onSignal,
        deps,
        stopped: false,
      };
      watches.push(watch);
      deps.onKind?.('observer');
      // The real watcher's first signal is left out: tests signal by hand.
      return () => {
        watch.stopped = true;
      };
    },
    sameFolder: (a, b) => Promise.resolve(a === b),
    gitVersions: () => Promise.resolve(null),
    gitVersion: () => Promise.reject(new Error('No repository')),
    ...options.files,
  };

  const controller = createController({
    kv,
    win,
    doc,
    clock,
    frames,
    files,
    fetchExample:
      options.fetchExample ??
      (() => Promise.resolve(options.example ?? { 'model.yaml': 'x' })),
  });

  async function settle(): Promise<void> {
    let idle = false;
    void controller.whenIdle().then(() => {
      idle = true;
    });
    for (let i = 0; i < 100 && !idle; i++) {
      await clock.advance(100);
    }
    if (!idle) throw new Error('The controller never went idle');
  }

  return {
    controller,
    store: controller.store,
    clock,
    doc,
    win,
    replaced,
    goTo(hash) {
      location.hash = hash;
      win.fire('hashchange');
    },
    frames,
    kv,
    puts,
    watches,
    watchOf(root) {
      const found = watches.filter((watch) => watch.root === root).at(-1);
      if (found === undefined) throw new Error(`${root.name} is not watched`);
      return found;
    },
    probes,
    access,
    writeAccess,
    writeAnswers,
    writeRequests,
    opfs,
    adapters,
    picks,
    copies,
    async openPicked(root) {
      picks.push(root);
      await controller.store.getState().openFolder();
      await settle();
    },
    settle,
    tearDown() {
      controller.dispose();
      if (clock.pending() !== 0) {
        throw new Error(`${clock.pending()} timer(s) left after dispose`);
      }
      if (doc.listeners() + win.listeners() !== 0) {
        throw new Error('Listeners left after dispose');
      }
    },
  };
}

/** A memory adapter and a handle standing for it, registered in the harness. */
export function addFolder(
  harness: Harness,
  name: string,
  files: Readonly<Record<string, string>>,
): { root: FileSystemDirectoryHandle; fs: FileSystemAdapter } {
  const root = fakeHandle(name);
  const fs = createMemoryFileSystem(files);
  harness.adapters.set(root, fs);
  return { root, fs };
}
