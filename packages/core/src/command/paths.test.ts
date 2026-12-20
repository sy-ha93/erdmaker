import { describe, expect, test, vi } from 'vitest';
import type { FileSystemAdapter } from '../fs/adapter.js';
import { createMemoryFileSystem } from '../fs/memory.js';
import { joinPath } from '../fs/path.js';
import {
  EMPTY_MANIFEST,
  entityItem,
  handModel,
  loadFiles,
} from '../testing/editing.js';
import { AWKWARD_STRINGS } from '../testing/generate.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import {
  dictionaryFolderOf,
  dictionaryFolders,
  fileSpace,
  InitialPaths,
  listReservedFiles,
  newItemFile,
  newLayoutPath,
  pathKey,
  pathKeys,
  reservedPaths,
} from './paths.js';
import type { CommandResult } from './types.js';
import { writeChanges } from './write-changes.js';

describe('새 배치 파일의 경로 (F10 FR-02, appendix B)', () => {
  test('layouts/<name>.json under the model folder, else the first free _2, _3, …', () => {
    expect(newLayoutPath('', 'sales', () => false)).toBe('layouts/sales.json');
    expect(newLayoutPath('billing', '_model', () => false)).toBe(
      'billing/layouts/_model.json',
    );
    const asked: string[] = [];
    const taken = new Set(['layouts/sales.json', 'layouts/sales_2.json']);
    expect(
      newLayoutPath('', 'sales', (path) => {
        asked.push(path);
        return taken.has(path);
      }),
    ).toBe('layouts/sales_3.json');
    expect(asked).toEqual([
      'layouts/sales.json',
      'layouts/sales_2.json',
      'layouts/sales_3.json',
    ]);
  });

  test('with a memory, the suffixes of a name start after the last one chosen; the name itself is asked first', () => {
    const memory = new Map<string, number>();
    const taken = new Set(['layouts/p.json']);
    const has = (path: string) => taken.has(path);
    expect(newLayoutPath('', 'p', has, memory)).toBe('layouts/p_2.json');
    expect(newLayoutPath('', 'p', has, memory)).toBe('layouts/p_3.json');
    expect(newLayoutPath('', 'q', has, memory)).toBe('layouts/q.json');
    taken.delete('layouts/p.json');
    expect(newLayoutPath('', 'p', has, memory)).toBe('layouts/p.json');
  });
});

describe('새 파일 경로: 비교 키', () => {
  test('letter case, NFC and NFD, full and half width give one key', () => {
    expect(pathKey('entities/Customer.yaml')).toBe(
      pathKey('entities/customer.yaml'),
    );
    expect(pathKey('entities/cUSTOMER.yaml')).toBe('entities/customer.yaml');
    expect(pathKey('entities/\u00e9.yaml')).toBe(
      pathKey('entities/e\u0301.yaml'),
    );
    expect(pathKey('entities/\u00c9.yaml')).toBe(
      pathKey('entities/\u00e9.yaml'),
    );
    expect(pathKey('entities/ＡＢＣ.yaml')).toBe(pathKey('entities/abc.yaml'));
  });

  test('other letters keep other keys', () => {
    const paths = [
      'entities/a.yaml',
      'entities/b.yaml',
      'entities/e.yaml',
      'entities/\u00e9.yaml',
      'entities/a_2.yaml',
      'Entities/a.yml',
      'subject-areas/a.yaml',
    ];
    expect(new Set(paths.map(pathKey)).size).toBe(paths.length);
  });

  test('never throws on lone surrogates and awkward text', () => {
    for (const text of [
      ...AWKWARD_STRINGS,
      '\ud800',
      'a\udc00b',
      '\udfff\ud800',
    ]) {
      expect(typeof pathKey(text)).toBe('string');
    }
    expect(pathKey('A\ud800')).toBe('a\ud800');
  });
});

/** A valid manifest item naming `dictionaries`, or none. */
const manifestNaming = (dictionaries?: string[]) => ({
  file: 'model.yaml',
  data: {
    formatVersion: '0.1',
    id: 'm',
    name: 'M',
    ...(dictionaries === undefined ? {} : { dictionaries }),
  },
});

describe('새 파일 경로', () => {
  test('a new item goes to entities/ or subject-areas/ under the model folder as given', () => {
    expect(newItemFile('', 'entities', 'order')).toBe('entities/order.yaml');
    expect(newItemFile('billing', 'entities', 'order')).toBe(
      'billing/entities/order.yaml',
    );
    expect(newItemFile('Billing', 'subject-areas', 'sales')).toBe(
      'Billing/subject-areas/sales.yaml',
    );
    expect(newItemFile('a/b', 'subject-areas', 'x_2')).toBe(
      'a/b/subject-areas/x_2.yaml',
    );
  });

  test('a path is in use when any used path has its key', () => {
    const space = fileSpace({
      dir: '',
      folder: 'entities',
      used: pathKeys([
        'model.yaml',
        'entities/Customer.yaml',
        'entities/É.yaml',
      ]),
      initial: new InitialPaths([]),
      dictionaryFolders: [],
    });
    expect(space.fileOf('customer')).toBe('entities/customer.yaml');
    expect(space.isUsed('entities/customer.yaml')).toBe(true);
    expect(space.isUsed('entities/e\u0301.yaml')).toBe(true);
    expect(space.isUsed('entities/customer_2.yaml')).toBe(false);
    expect(space.isUsed('entities/model.yaml')).toBe(false);
  });

  test('a path that differs from initial paths only by key names the first of them in code unit order', () => {
    const initial = new InitialPaths([
      'entities/customer.yaml',
      'entities/cUstomer.yaml',
      'entities/Customer.yaml',
      'entities/order.yaml',
    ]);
    // Code unit order: `Customer` < `cUstomer` < `customer`.
    expect(initial.otherCase('entities/customer.yaml')).toBe(
      'entities/Customer.yaml',
    );
    expect(initial.otherCase('entities/Customer.yaml')).toBe(
      'entities/cUstomer.yaml',
    );
    expect(initial.otherCase('entities/CUSTOMER.yaml')).toBe(
      'entities/Customer.yaml',
    );
    expect(initial.otherCase('entities/order.yaml')).toBeUndefined();
    expect(initial.otherCase('entities/Order.yaml')).toBe(
      'entities/order.yaml',
    );
    expect(initial.otherCase('entities/other.yaml')).toBeUndefined();
    expect(initial.has('entities/order.yaml')).toBe(true);
    expect(initial.has('entities/Order.yaml')).toBe(false);
  });

  test('an initial path with the same text alone is not another case', () => {
    const initial = new InitialPaths(['entities/customer.yaml']);
    expect(initial.otherCase('entities/customer.yaml')).toBeUndefined();
    const nfd = new InitialPaths(['entities/e\u0301.yaml']);
    expect(nfd.otherCase('entities/\u00e9.yaml')).toBe('entities/e\u0301.yaml');
  });

  test('dictionary folders: dictionaries, else dictionary; absolute entries dropped; normalized under the model folder', () => {
    expect(dictionaryFolders('', undefined)).toEqual(['dictionary']);
    expect(dictionaryFolders('m', undefined)).toEqual(['m/dictionary']);
    expect(dictionaryFolders('m', manifestNaming())).toEqual(['m/dictionary']);
    expect(
      dictionaryFolders(
        'm',
        manifestNaming(['../dictionary', 'words/./a', '/abs', 'C:\\x', '\\x']),
      ),
    ).toEqual(['dictionary', 'm/words/a']);
    expect(dictionaryFolders('', manifestNaming(['.']))).toEqual(['']);
    expect(dictionaryFolders('m', manifestNaming(['..']))).toEqual(['']);
    expect(dictionaryFolders('', manifestNaming([]))).toEqual([]);
  });

  test('dictionary folders: joinPath(dir, entry) when that is 4096 characters or fewer, else left out', () => {
    // Final review: the limit is on the folder as loadModel names it, so
    // a long entry that normalizes short is kept, and `..` that climb out
    // of a long model folder are counted, not guessed.
    const deep = 'a/'.repeat(1000).slice(0, -1); // 1999 characters
    const dirs = ['', 'm', 'm/./n/', '../up', deep, `x/../${'y'.repeat(4090)}`];
    const entries = [
      'entities',
      `entities${'/'.repeat(5000)}`,
      `${'a/'.repeat(2100)}${'../'.repeat(2100)}entities`,
      '..',
      '../..',
      `${'../'.repeat(1001)}z`,
      `${'../'.repeat(500)}${'a/'.repeat(500)}entities`, // climbs back into `deep`
      'y'.repeat(4096),
      'y'.repeat(4097),
      `${'y'.repeat(4000)}/${'z'.repeat(200)}/..`,
    ];
    for (const dir of dirs) {
      for (const entry of entries) {
        const joined = joinPath(dir, entry);
        expect(
          dictionaryFolders(dir, manifestNaming([entry])),
          `${dir.length} ${entry.length}`,
        ).toEqual(joined.length <= 4096 ? [joined] : []);
      }
    }
    // The combined length is over the limit and the folder is not.
    const replay = `${'../'.repeat(500)}${'a/'.repeat(500)}entities`;
    expect(deep.length + 1 + replay.length).toBeGreaterThan(4096);
    expect(dictionaryFolders(deep, manifestNaming([replay]))).toEqual([
      `${deep}/entities`,
    ]);
  });

  test('inside a dictionary folder: leading components compared by key; the opened folder holds every path', () => {
    expect(dictionaryFolderOf('entities/customer.yaml', ['entities'])).toBe(
      'entities',
    );
    expect(dictionaryFolderOf('entities/customer.yaml', ['Entities'])).toBe(
      'Entities',
    );
    expect(
      dictionaryFolderOf('entities/customer.yaml', ['entities-old']),
    ).toBeUndefined();
    expect(
      dictionaryFolderOf('entities/customer.yaml', ['entit']),
    ).toBeUndefined();
    expect(dictionaryFolderOf('billing/entities/a.yaml', ['billing'])).toBe(
      'billing',
    );
    expect(
      dictionaryFolderOf('billing/entities/a.yaml', [
        'dictionary',
        'billing/entities',
      ]),
    ).toBe('billing/entities');
    expect(dictionaryFolderOf('entities/a.yaml', [''])).toBe('.');
    expect(
      dictionaryFolderOf('entities/a.yaml', ['dictionary']),
    ).toBeUndefined();
    // The path itself is not inside a folder of its own name.
    expect(
      dictionaryFolderOf('entities/a.yaml', ['entities/a.yaml']),
    ).toBeUndefined();
    expect(dictionaryFolderOf('entities/a.yaml', [])).toBeUndefined();
  });

  test('a dictionary folder at or above the opened folder holds every model path', () => {
    const inside = (dir: string, entries: string[], path: string) =>
      dictionaryFolderOf(path, dictionaryFolders(dir, manifestNaming(entries)));
    expect(inside('', ['.'], 'entities/a.yaml')).toBe('.');
    expect(inside('', ['..'], 'entities/a.yaml')).toBe('..');
    expect(inside('', ['../..'], 'subject-areas/a.yaml')).toBe('../..');
    expect(inside('m', ['../..'], 'm/entities/a.yaml')).toBe('..');
    expect(inside('m', ['..'], 'm/entities/a.yaml')).toBe('.');
    expect(inside('', ['../shared'], 'entities/a.yaml')).toBeUndefined();
    expect(inside('m', ['../shared'], 'm/entities/a.yaml')).toBeUndefined();
  });

  test('the file space answers the dictionary folder for its folder', () => {
    const space = fileSpace({
      dir: '',
      folder: 'subject-areas',
      used: new Set(),
      initial: new InitialPaths([]),
      dictionaryFolders: ['subject-areas'],
    });
    expect(space.dictionaryFolderOf('subject-areas/a.yaml')).toBe(
      'subject-areas',
    );
  });

  test('reserved paths are normalized, without the paths of the initial model, once each', () => {
    const initial = new InitialPaths(['entities/a.yaml', 'model.yaml']);
    expect(
      reservedPaths(
        [
          'entities/a.yaml',
          'entities//b.yaml',
          './entities/b.yaml',
          'entities/A.yaml',
          'subject-areas/x.yaml',
        ],
        initial,
      ),
    ).toEqual(['entities/b.yaml', 'entities/A.yaml', 'subject-areas/x.yaml']);
    expect(reservedPaths([], initial)).toEqual([]);
    expect(reservedPaths(['model.yaml'], initial)).toEqual([]);
    // Entries that normalize to nothing are ignored.
    expect(reservedPaths(['', '.', 'a/..', 'x'], initial)).toEqual(['x']);
  });

  test('reserved files that are not an array of strings throw one TypeError', () => {
    const initial = new InitialPaths([]);
    // An index is read through its descriptor only: that trap is the one.
    const throwing = new Proxy(['a'], {
      getOwnPropertyDescriptor(target, key) {
        if (key === '0') throw new Error('trap');
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    const badLength = new Proxy(['a'], {
      get(target, key, receiver) {
        if (key === 'length') throw new Error('trap');
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const revoked = Proxy.revocable([], {});
    revoked.revoke();
    for (const input of [
      new Set(['a']),
      'entities/a.yaml',
      null,
      { length: 0 },
      ['a', 1],
      // eslint-disable-next-line no-sparse-arrays
      ['a', , 'b'],
      [undefined],
      throwing,
      badLength,
      revoked.proxy,
    ]) {
      expect(() => reservedPaths(input, initial)).toThrow(
        new TypeError(
          'Cannot edit the model: reservedFiles is not a list of paths',
        ),
      );
      try {
        reservedPaths(input, initial);
      } catch (error) {
        expect(error).toBeInstanceOf(TypeError);
      }
    }
  });

  test('reserved files whose length no array can have are refused before an index is read', () => {
    const initial = new InitialPaths([]);
    const refusal = new TypeError(
      'Cannot edit the model: reservedFiles is not a list of paths',
    );
    for (const length of [NaN, -1, 1.5, 2 ** 32, Infinity, '1', undefined]) {
      const read: PropertyKey[] = [];
      const lying = new Proxy(['a'], {
        get(target, key, receiver) {
          read.push(key);
          return key === 'length'
            ? length
            : (Reflect.get(target, key, receiver) as unknown);
        },
        getOwnPropertyDescriptor(target, key) {
          read.push(key);
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      });
      expect(() => reservedPaths(lying, initial), String(length)).toThrow(
        refusal,
      );
      expect(read, String(length)).toEqual(['length']);
    }
  });

  test('an inflated length is refused at the first index that is not there', () => {
    const initial = new InitialPaths([]);
    const read: string[] = [];
    // Every index reads as a string through `get`, but only 0 and 1 exist.
    const inflated = new Proxy(['a', 'b'], {
      get(target, key, receiver) {
        if (key === 'length') return 2 ** 32 - 1;
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          read.push(`get ${key}`);
          return 'x';
        }
        return Reflect.get(target, key, receiver) as unknown;
      },
      getOwnPropertyDescriptor(target, key) {
        read.push(`own ${String(key)}`);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
    expect(() => reservedPaths(inflated, initial)).toThrow(
      new TypeError(
        'Cannot edit the model: reservedFiles is not a list of paths',
      ),
    );
    // Each index through its descriptor only, up to the first missing one.
    expect(read).toEqual(['own 0', 'own 1', 'own 2']);
    // An accessor index is refused without calling it.
    const called: number[] = [];
    const accessor: string[] = ['a'];
    Object.defineProperty(accessor, 0, {
      get: () => {
        called.push(0);
        return 'a';
      },
    });
    expect(() => reservedPaths(accessor, initial)).toThrow(TypeError);
    expect(called).toEqual([]);
    // The longest length an array may have is taken when the entries are there.
    expect(reservedPaths(['a'], initial)).toEqual(['a']);
  });

  test('reserved files stop at the first entry that is not a string, and use the value of its descriptor', () => {
    const initial = new InitialPaths([]);
    const refusal = new TypeError(
      'Cannot edit the model: reservedFiles is not a list of paths',
    );
    // Codex: 10,001 indexes were read before the TypeError.
    const examined: string[] = [];
    const indexKey = (key: PropertyKey) =>
      typeof key === 'string' && /^\d+$/.test(key);
    const many = new Proxy(
      [false, ...Array.from({ length: 10_000 }, () => 'a')],
      {
        get(target, key, receiver) {
          if (indexKey(key)) examined.push(key as string);
          return Reflect.get(target, key, receiver) as unknown;
        },
        getOwnPropertyDescriptor(target, key) {
          if (indexKey(key)) examined.push(key as string);
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      },
    );
    expect(() => reservedPaths(many, initial)).toThrow(refusal);
    expect(new Set(examined)).toEqual(new Set(['0']));
    // Codex: a `get` trap's string in place of the data value 42 was taken.
    const replaced = new Proxy([42], {
      get: (target, key, receiver) =>
        key === '0'
          ? 'entities/customer.yaml'
          : (Reflect.get(target, key, receiver) as unknown),
    });
    expect(() => reservedPaths(replaced, initial)).toThrow(refusal);
    // The descriptor's value is what is kept, not what `get` says.
    const said = new Proxy(['entities/a.yaml'], {
      get: (target, key, receiver) =>
        key === '0'
          ? 'entities/b.yaml'
          : (Reflect.get(target, key, receiver) as unknown),
    });
    expect(reservedPaths(said, initial)).toEqual(['entities/a.yaml']);
  });

  describe('listReservedFiles', () => {
    const counting = (fs: FileSystemAdapter) => {
      const list = vi.fn(fs.list.bind(fs));
      return { fs: { ...fs, list }, list };
    };

    test('everything directly under entities/, subject-areas/, relationships/, subtypes/ and layouts/: model files, folders, broken files (F04 FR-01, F10 FR-02)', async () => {
      const { fs, list } = counting(
        createMemoryFileSystem({
          'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
          'entities/a.yaml': 'id: a\nname: A\nattributes: []\n',
          'entities/b.yaml/inner.yaml': 'x: 1\n',
          'entities/c.yaml': ': : :\n',
          'subject-areas/s.yaml': 'id: s\nname: S\nentities: []\n',
          'relationships/r.yaml': 'id: r\n',
          'relationships/q.yaml/inner.yaml': 'x: 1\n',
          'subtypes/t.yaml': ': : :\n',
          'layouts/main.json': '{}',
        }),
      );
      expect(await listReservedFiles(fs, '')).toEqual([
        'entities/a.yaml',
        'entities/b.yaml',
        'entities/c.yaml',
        'layouts/main.json',
        'relationships/q.yaml',
        'relationships/r.yaml',
        'subject-areas/s.yaml',
        'subtypes/t.yaml',
      ]);
      expect(list).toHaveBeenCalledTimes(5);
      expect(list.mock.calls).toEqual([
        ['entities'],
        ['subject-areas'],
        ['relationships'],
        ['subtypes'],
        ['layouts'],
      ]);
    });

    test('a model with a folder lists under it, and nothing there is an empty list', async () => {
      const { fs, list } = counting(
        createMemoryFileSystem({
          'billing/model.yaml': 'x',
          'billing/subject-areas/Z.yaml': 'x',
          'billing/subject-areas/a.YAML': 'x',
          'entities/outside.yaml': 'x',
        }),
      );
      expect(await listReservedFiles(fs, 'billing')).toEqual([
        'billing/subject-areas/Z.yaml',
        'billing/subject-areas/a.YAML',
      ]);
      expect(list.mock.calls).toEqual([
        ['billing/entities'],
        ['billing/subject-areas'],
        ['billing/relationships'],
        ['billing/subtypes'],
        ['billing/layouts'],
      ]);
    });

    test('in code unit order whatever order the adapter lists in', async () => {
      const fs: FileSystemAdapter = {
        ...createMemoryFileSystem(),
        list: (dir) =>
          Promise.resolve(
            dir === 'entities'
              ? [
                  { name: 'b.yaml', kind: 'file' },
                  { name: 'B.yaml', kind: 'directory' },
                  { name: 'a.yaml', kind: 'file' },
                ]
              : [{ name: 'z.yaml', kind: 'file' }],
          ),
      };
      expect(await listReservedFiles(fs, '')).toEqual([
        'entities/B.yaml',
        'entities/a.yaml',
        'entities/b.yaml',
        'layouts/z.yaml',
        'relationships/z.yaml',
        'subject-areas/z.yaml',
        'subtypes/z.yaml',
      ]);
    });

    test('an adapter error passes through', async () => {
      const error = new Error('EACCES');
      const fs: FileSystemAdapter = {
        ...createMemoryFileSystem(),
        list: () => Promise.reject(error),
      };
      await expect(listReservedFiles(fs, '')).rejects.toBe(error);
    });
  });
});

describe('새 파일 경로', () => {
  describe('편집기에서', () => {
    const idOf = (result: CommandResult) => (result.ok ? result.id : result);
    const create = (name: string, id?: string) => ({
      type: 'entity.create',
      name,
      ...(id === undefined ? {} : { id }),
    });

    test('under the model folder dir: entities/ and subject-areas/', () => {
      const editor = createEditor(handModel({ dir: 'billing' }));
      expect(idOf(editor.execute(create('Invoice')))).toBe('invoice');
      expect(
        idOf(editor.execute({ type: 'subjectArea.create', name: 'Bills' })),
      ).toBe('bills');
      expect(editor.model.entities[0]!.file).toBe(
        'billing/entities/invoice.yaml',
      );
      expect(editor.model.subjectAreas[0]!.file).toBe(
        'billing/subject-areas/bills.yaml',
      );
    });

    test('a path in use with other letters, and a reserved path, move the id on', () => {
      const editor = createEditor(
        handModel({
          entities: [entityItem('cust', {}, 'entities/Customer.yaml')],
        }),
        { reservedFiles: ['entities/tag_2.yaml'] },
      );
      expect(idOf(editor.execute(create('Customer')))).toBe('customer_2');
      expect(idOf(editor.execute(create('tag_2')))).toBe('tag_2_2');
    });

    test('the output of listReservedFiles as reservedFiles: delete and make again, b_2 and c_2', async () => {
      const files = {
        'model.yaml': EMPTY_MANIFEST,
        'entities/a.yaml': 'id: a\nname: a\nattributes: []\n',
        'entities/b.yaml/inner.yaml': 'x: 1\n',
        'entities/c.yaml': ': : :\n',
      };
      const fs = createMemoryFileSystem(files);
      const model = await loadFiles(files);
      const reservedFiles = await listReservedFiles(fs, '');
      expect(reservedFiles).toEqual([
        'entities/a.yaml',
        'entities/b.yaml',
        'entities/c.yaml',
      ]);
      const editor = createEditor(model, { reservedFiles });
      expect(
        editor.execute({
          type: 'batch',
          commands: [{ type: 'entity.delete', id: 'a' }, create('a', 'a')],
        }).ok,
      ).toBe(true);
      expect(idOf(editor.execute(create('b')))).toBe('b_2');
      expect(idOf(editor.execute(create('c')))).toBe('c_2');

      // Without them, b is b, and saving meets the folder entities/b.yaml.
      const unaware = createEditor(model);
      expect(idOf(unaware.execute(create('b')))).toBe('b');
      const recording = recordingFileSystem(files);
      recording.clear();
      await expect(
        writeChanges(recording, model, unaware.model),
      ).rejects.toThrow(
        new Error(
          'Cannot save: entities/b.yaml already exists and is not part of the model',
        ),
      );
      expect(recording.paths('writeText')).toEqual([]);
      expect(recording.paths('remove')).toEqual([]);
    });

    test('letter case: Customer.yaml loaded, customer.yaml loaded, and the three files', () => {
      const refusal = (message: string) => ({
        ok: false,
        code: 'id-taken',
        message,
        issues: [],
      });
      const upper = createEditor(
        handModel({
          entities: [entityItem('customer', {}, 'entities/Customer.yaml')],
        }),
      );
      upper.execute({ type: 'entity.delete', id: 'customer' });
      expect(upper.execute(create('X', 'customer'))).toEqual(
        refusal(
          'entity id "customer" cannot be used: a file with another letter case was loaded: entities/Customer.yaml',
        ),
      );
      expect(idOf(upper.execute(create('Customer')))).toBe('customer_2');

      const lower = createEditor(
        handModel({ entities: [entityItem('customer')] }),
      );
      lower.execute({ type: 'entity.delete', id: 'customer' });
      expect(idOf(lower.execute(create('X', 'customer')))).toBe('customer');

      const three = createEditor(
        handModel({
          entities: [
            entityItem('a', {}, 'entities/Customer.yaml'),
            entityItem('b', {}, 'entities/cUstomer.yaml'),
            entityItem('customer'),
          ],
        }),
      );
      three.execute({ type: 'entity.delete', id: 'customer' });
      expect(three.execute(create('X', 'customer'))).toEqual(
        refusal(
          'entity id "customer" cannot be used: entities/customer.yaml is already in use',
        ),
      );
      three.execute({
        type: 'batch',
        commands: [
          { type: 'entity.delete', id: 'a' },
          { type: 'entity.delete', id: 'b' },
        ],
      });
      const fifth = refusal(
        'entity id "customer" cannot be used: a file with another letter case was loaded: entities/Customer.yaml',
      );
      expect(three.execute(create('X', 'customer'))).toEqual(fifth);
      three.undo();
      three.redo();
      expect(three.execute(create('X', 'customer'))).toEqual(fifth);
      three.undo();
      three.execute({
        type: 'batch',
        commands: [
          { type: 'entity.delete', id: 'a' },
          { type: 'entity.delete', id: 'b' },
        ],
      });
      expect(three.execute(create('X', 'customer'))).toEqual(fifth);
    });

    test('a folder entities/Customer.yaml: deleting old and making customer in a batch is refused on saving', async () => {
      const files = {
        'model.yaml': EMPTY_MANIFEST,
        'entities/old.yaml': 'id: old\nname: old\nattributes: []\n',
        'entities/Customer.yaml/inner.yaml': 'x: 1\n',
      };
      const fs = recordingFileSystem(files);
      const model = await loadFiles(files);
      const editor = createEditor(model);
      expect(
        editor.execute({
          type: 'batch',
          commands: [
            { type: 'entity.delete', id: 'old' },
            create('Customer', 'customer'),
          ],
        }).ok,
      ).toBe(true);
      fs.clear();
      await expect(writeChanges(fs, model, editor.model)).rejects.toThrow(
        new Error(
          'Cannot save: entities/customer.yaml already exists and is not part of the model',
        ),
      );
      expect(fs.paths('writeText')).toEqual([]);
      expect(fs.paths('remove')).toEqual([]);
    });
  });
});
