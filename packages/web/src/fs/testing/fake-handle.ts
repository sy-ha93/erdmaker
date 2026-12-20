/**
 * An in-memory stand-in for `FileSystemDirectoryHandle` and
 * `FileSystemFileHandle`: only what the adapter, the probe and the watcher
 * use (appendix A, last paragraph). Errors are `DOMException`s with the
 * names the browser gives. Handles find their entry by path from the root at
 * every call, as the origin private file system does: a handle to a removed
 * entry fails with `NotFoundError`, and works again once the entry is made
 * again with the same name.
 */

type Bytes = Uint8Array<ArrayBuffer>;

interface FileNode {
  kind: 'file';
  bytes: Bytes;
  lastModified: number;
}

interface FolderNode {
  kind: 'directory';
  children: Map<string, FileNode | FolderNode>;
}

type FakeNode = FileNode | FolderNode;

/** The calls a test can make fail once, with the error it gives. */
export type FaultPoint =
  | 'entries'
  | 'getDirectoryHandle'
  | 'getFileHandle'
  | 'removeEntry'
  | 'getFile'
  | 'createWritable'
  | 'write'
  | 'close'
  | 'requestPermission';

/** What a test sees and turns on a fake folder. */
export interface FakeFolder {
  /** The opened folder's handle, as the adapter receives it. */
  readonly root: FileSystemDirectoryHandle;
  /** What `queryPermission({ mode: 'read' })` answers. Anything but `granted` makes every other call reject with `NotAllowedError`. */
  permission: PermissionState;
  /** What `requestPermission({ mode: 'read' })` answers (and then sets `permission` to). */
  requestAnswer: PermissionState;
  /**
   * The write permission. `queryPermission({ mode: 'readwrite' })` answers
   * it while `permission` is `granted`, and `permission` otherwise. Anything
   * but `granted` makes every call that changes the folder (creating,
   * writing, removing) reject with `NotAllowedError`.
   */
  writePermission: PermissionState;
  /** What `requestPermission({ mode: 'readwrite' })` answers (and then sets `writePermission` to; `granted` grants reading too). */
  writeRequestAnswer: PermissionState;
  /**
   * Calls in order: `queryPermission`, `requestPermission` (read mode),
   * `queryPermission readwrite`, `requestPermission readwrite`,
   * `removeEntry <path>`, `abort <path>`. Pushed when the call is made.
   */
  readonly calls: string[];
  /** Removes the opened folder: then as the browser's removed folder (spec 2장). */
  removeRoot(): void;
  /** Makes the opened folder again with what it held. */
  restoreRoot(): void;
  /** The next call at `point` rejects with `error`. */
  failNext(point: FaultPoint, error: unknown): void;
  /** Every file's bytes by path, in code unit order. */
  files(): Record<string, Bytes>;
  /** One file's text (UTF-8, BOM kept), or `undefined`. */
  text(path: string): string | undefined;
  /** Writes a file (and its folders) as another program would. */
  put(path: string, content: string | Uint8Array): void;
  /** Makes an empty folder (and its parents). */
  makeFolder(path: string): void;
  /** Removes an entry and what it holds, as another program would. */
  delete(path: string): void;
}

interface ModeDescriptor {
  mode?: 'read' | 'readwrite';
}

const domError = (name: string, message: string) =>
  new DOMException(message, name);

const notFound = () =>
  domError(
    'NotFoundError',
    'A requested file or directory could not be found.',
  );
const typeMismatch = () =>
  domError(
    'TypeMismatchError',
    'The path supplied exists, but was not an entry of requested type.',
  );
const notAllowed = () =>
  domError('NotAllowedError', 'The request is not allowed.');

/** Names a handle refuses, as Chromium does: empty, `.`, `..`, or holding `/` or `\`. */
function checkName(name: string): void {
  if (
    name === '' ||
    name === '.' ||
    name === '..' ||
    name.includes('/') ||
    name.includes('\\')
  ) {
    throw new TypeError(`Name is not allowed: ${JSON.stringify(name)}`);
  }
}

const encoder = new TextEncoder();
const toBytes = (content: string | Uint8Array): Bytes =>
  typeof content === 'string'
    ? encoder.encode(content)
    : new Uint8Array(content);

/** The fake folder each directory handle belongs to. */
const owners = new WeakMap<object, object>();

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A fake opened folder holding `files` (path → text or bytes; text is written
 * as UTF-8). Folders list their entries in the order they were made, which is
 * not sorted unless the test makes them so.
 */
export function createFakeFolder(
  files: Readonly<Record<string, string | Uint8Array>> = {},
  name = 'root',
): FakeFolder {
  let tree: FolderNode = { kind: 'directory', children: new Map() };
  let alive = true;
  let clock = 1_700_000_000_000;
  const faults = new Map<FaultPoint, unknown[]>();
  /** Which folder and path a handle of this fake stands for (`isSameEntry`). */
  const places = new WeakMap<object, string>();
  const self = {};

  const state = {
    permission: 'granted' as PermissionState,
    requestAnswer: 'granted' as PermissionState,
    writePermission: 'granted' as PermissionState,
    writeRequestAnswer: 'granted' as PermissionState,
  };
  const calls: string[] = [];

  /** Throws the error queued for `point`, if any. */
  function fault(point: FaultPoint): void {
    const queue = faults.get(point);
    if (queue && queue.length > 0) throw queue.shift();
  }

  function guard(): void {
    if (state.permission !== 'granted') throw notAllowed();
  }

  function guardWrite(): void {
    guard();
    if (state.writePermission !== 'granted') throw notAllowed();
  }

  /** The node at `path`, or a thrown `NotFoundError`/`TypeMismatchError`. */
  function resolve(path: readonly string[], kind: FakeNode['kind']): FakeNode {
    if (!alive) throw notFound();
    let node: FakeNode = tree;
    for (const segment of path) {
      if (node.kind !== 'directory') throw typeMismatch();
      const next = node.children.get(segment);
      if (next === undefined) throw notFound();
      node = next;
    }
    if (node.kind !== kind) throw typeMismatch();
    return node;
  }

  const folderAt = (path: readonly string[]) =>
    resolve(path, 'directory') as FolderNode;

  const run = async <T>(
    point: FaultPoint,
    body: () => T,
    writes = false,
  ): Promise<T> => {
    // Settled later than the call, as the browser's promises are.
    await Promise.resolve();
    if (writes) guardWrite();
    else guard();
    fault(point);
    return body();
  };

  function fileHandle(path: readonly string[]): FileSystemFileHandle {
    const handle = {
      kind: 'file' as const,
      name: path[path.length - 1],
      queryPermission: (descriptor?: ModeDescriptor) =>
        permissionQuery(descriptor),
      requestPermission: (descriptor?: ModeDescriptor) =>
        permissionRequest(descriptor),
      getFile: () =>
        run('getFile', () => {
          const node = resolve(path, 'file') as FileNode;
          const bytes = node.bytes.slice();
          return {
            size: bytes.byteLength,
            lastModified: node.lastModified,
            arrayBuffer: () => Promise.resolve(bytes.buffer),
          };
        }),
      createWritable: () =>
        run(
          'createWritable',
          () => {
            resolve(path, 'file');
            let swap: Uint8Array[] = [];
            let open = true;
            const ensureOpen = () => {
              if (!open) throw new TypeError('The stream is closed.');
            };
            return {
              write: (data: string | Uint8Array | ArrayBuffer) =>
                run(
                  'write',
                  () => {
                    ensureOpen();
                    swap.push(
                      data instanceof ArrayBuffer
                        ? new Uint8Array(data)
                        : toBytes(data),
                    );
                  },
                  true,
                ),
              close: () =>
                run(
                  'close',
                  () => {
                    ensureOpen();
                    open = false;
                    const node = resolve(path, 'file') as FileNode;
                    const size = swap.reduce(
                      (n, part) => n + part.byteLength,
                      0,
                    );
                    const bytes = new Uint8Array(size);
                    let at = 0;
                    for (const part of swap) {
                      bytes.set(part, at);
                      at += part.byteLength;
                    }
                    node.bytes = bytes;
                    node.lastModified = ++clock;
                  },
                  true,
                ),
              abort: () => {
                calls.push(`abort ${path.join('/')}`);
                open = false;
                swap = [];
                return Promise.resolve();
              },
            };
          },
          true,
        ),
    };
    return handle as unknown as FileSystemFileHandle;
  }

  function folderHandle(path: readonly string[]): FileSystemDirectoryHandle {
    const handle = {
      kind: 'directory' as const,
      name: path.length === 0 ? name : path[path.length - 1],
      queryPermission: (descriptor?: ModeDescriptor) =>
        permissionQuery(descriptor),
      requestPermission: (descriptor?: ModeDescriptor) =>
        permissionRequest(descriptor),
      getDirectoryHandle: (child: string, options?: { create?: boolean }) =>
        run(
          'getDirectoryHandle',
          () => {
            checkName(child);
            const folder = folderAt(path);
            const found = folder.children.get(child);
            if (found === undefined) {
              if (!options?.create) throw notFound();
              folder.children.set(child, {
                kind: 'directory',
                children: new Map(),
              });
            } else if (found.kind !== 'directory') {
              throw typeMismatch();
            }
            return folderHandle([...path, child]);
          },
          options?.create === true,
        ),
      getFileHandle: (child: string, options?: { create?: boolean }) =>
        run(
          'getFileHandle',
          () => {
            checkName(child);
            const folder = folderAt(path);
            const found = folder.children.get(child);
            if (found === undefined) {
              if (!options?.create) throw notFound();
              folder.children.set(child, {
                kind: 'file',
                bytes: new Uint8Array(0),
                lastModified: ++clock,
              });
            } else if (found.kind !== 'file') {
              throw typeMismatch();
            }
            return fileHandle([...path, child]);
          },
          options?.create === true,
        ),
      removeEntry: (child: string, options?: { recursive?: boolean }) => {
        calls.push(`removeEntry ${[...path, child].join('/')}`);
        return run(
          'removeEntry',
          () => {
            checkName(child);
            const folder = folderAt(path);
            const found = folder.children.get(child);
            if (found === undefined) throw notFound();
            if (
              found.kind === 'directory' &&
              found.children.size > 0 &&
              !options?.recursive
            ) {
              throw domError(
                'InvalidModificationError',
                'The object can not be modified in this way.',
              );
            }
            folder.children.delete(child);
          },
          true,
        );
      },
      entries: () => entries(path),
      isSameEntry: (other: FileSystemHandle) =>
        Promise.resolve(
          other.kind === 'directory' &&
            places.get(other) === path.join('/') &&
            owners.get(other) === self,
        ),
    };
    places.set(handle, path.join('/'));
    owners.set(handle, self);
    return handle as unknown as FileSystemDirectoryHandle;
  }

  async function* entries(
    path: readonly string[],
  ): AsyncGenerator<[string, FileSystemHandle]> {
    const names = await run('entries', () => [
      ...folderAt(path).children.keys(),
    ]);
    for (const child of names) {
      await Promise.resolve();
      guard();
      const node = alive ? folderAt(path).children.get(child) : undefined;
      if (node === undefined) continue;
      yield [
        child,
        node.kind === 'file'
          ? fileHandle([...path, child])
          : folderHandle([...path, child]),
      ];
    }
  }

  const writeAccess = (): PermissionState =>
    state.permission === 'granted' ? state.writePermission : state.permission;

  function permissionQuery(
    descriptor?: ModeDescriptor,
  ): Promise<PermissionState> {
    if (descriptor?.mode === 'readwrite') {
      calls.push('queryPermission readwrite');
      return Promise.resolve(writeAccess());
    }
    calls.push('queryPermission');
    return Promise.resolve(state.permission);
  }

  function permissionRequest(
    descriptor?: ModeDescriptor,
  ): Promise<PermissionState> {
    // Logged when called, before any await: a test sees whether the request
    // left within the caller's own call stack.
    if (descriptor?.mode === 'readwrite') {
      calls.push('requestPermission readwrite');
      try {
        fault('requestPermission');
      } catch (error) {
        return Promise.reject(error);
      }
      state.writePermission = state.writeRequestAnswer;
      if (state.writePermission === 'granted') state.permission = 'granted';
      return Promise.resolve(writeAccess());
    }
    calls.push('requestPermission');
    state.permission = state.requestAnswer;
    return Promise.resolve(state.permission);
  }

  /** The folder at `path` for a test's own writes, made as needed. */
  function makeFolders(path: readonly string[]): FolderNode {
    let folder = tree;
    for (const segment of path) {
      const next = folder.children.get(segment);
      if (next === undefined) {
        const made: FolderNode = { kind: 'directory', children: new Map() };
        folder.children.set(segment, made);
        folder = made;
      } else if (next.kind === 'directory') {
        folder = next;
      } else {
        throw new Error(`Not a folder: ${segment}`);
      }
    }
    return folder;
  }

  const split = (path: string) => path.split('/').filter((s) => s !== '');

  const fake: FakeFolder = {
    root: folderHandle([]),
    get permission() {
      return state.permission;
    },
    set permission(value) {
      state.permission = value;
    },
    get requestAnswer() {
      return state.requestAnswer;
    },
    set requestAnswer(value) {
      state.requestAnswer = value;
    },
    get writePermission() {
      return state.writePermission;
    },
    set writePermission(value) {
      state.writePermission = value;
    },
    get writeRequestAnswer() {
      return state.writeRequestAnswer;
    },
    set writeRequestAnswer(value) {
      state.writeRequestAnswer = value;
    },
    calls,
    removeRoot() {
      alive = false;
    },
    restoreRoot() {
      alive = true;
    },
    failNext(point, error) {
      faults.set(point, [...(faults.get(point) ?? []), error]);
    },
    files() {
      const out: Record<string, Bytes> = {};
      const walk = (folder: FolderNode, prefix: string) => {
        for (const [child, node] of folder.children) {
          if (node.kind === 'file') out[prefix + child] = node.bytes.slice();
          else walk(node, `${prefix}${child}/`);
        }
      };
      walk(tree, '');
      return Object.fromEntries(
        Object.entries(out).sort(([a], [b]) => byCodeUnits(a, b)),
      );
    },
    text(path) {
      const bytes = fake.files()[split(path).join('/')];
      return bytes === undefined
        ? undefined
        : new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    },
    put(path, content) {
      const segments = split(path);
      const folder = makeFolders(segments.slice(0, -1));
      folder.children.set(segments[segments.length - 1], {
        kind: 'file',
        bytes: toBytes(content),
        lastModified: ++clock,
      });
    },
    makeFolder(path) {
      makeFolders(split(path));
    },
    delete(path) {
      const segments = split(path);
      if (segments.length === 0) {
        tree = { kind: 'directory', children: new Map() };
        return;
      }
      makeFolders(segments.slice(0, -1)).children.delete(
        segments[segments.length - 1],
      );
    },
  };
  for (const [path, content] of Object.entries(files)) fake.put(path, content);
  return fake;
}
