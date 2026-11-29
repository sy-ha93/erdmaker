import { beforeEach, describe, expect, test, vi } from 'vitest';
import { loadModel } from '../model/load.js';
import { serializeItem } from '../model/serialize-item.js';
import type {
  DictionaryData,
  EntityData,
  Model,
  ModelItem,
} from '../model/types.js';
import type { SchemaName } from '../schema/ajv.js';
import { exampleFiles } from '../testing/example.js';
import { Random } from '../testing/generate.js';
import {
  recordingFileSystem,
  type RecordingFileSystem,
} from '../testing/recording-fs.js';
import { serializeModel } from '../model/serialize.js';
import { STANDARD } from '../testing/dictionary-models.js';
import { createEditor } from './editor.js';
import { writeChanges } from './write-changes.js';

vi.mock('../model/serialize-item.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../model/serialize-item.js')>();
  return { ...actual, serializeItem: vi.fn(actual.serializeItem) };
});

const MANIFEST_TEXT = 'formatVersion: "0.1"\nid: m\nname: M\n';

const emptyModel = (partial: Partial<Model> = {}): Model => ({
  dir: '',
  entities: [],
  relationships: [],
  subtypes: [],
  subjectAreas: [],
  layouts: [],
  dictionaries: [],
  ...partial,
});

const dictionary = (
  file: string,
  data: DictionaryData,
): ModelItem<DictionaryData> => ({ file, data });

const entity = (file: string, id: string): ModelItem<EntityData> => ({
  file,
  data: { id, name: id, attributes: [] },
});

const word = (id: string, name: string) => ({ words: [{ id, name }] });

const textOf = (item: ModelItem<unknown>, schema: SchemaName) =>
  serializeItem(item.file, item.data, schema);

/** Clears the record and the serializer spy: call right before `writeChanges`. */
function ready(fs: RecordingFileSystem): void {
  fs.clear();
  vi.mocked(serializeItem).mockClear();
}

const serialized = () =>
  vi.mocked(serializeItem).mock.calls.map(([file]) => file);

beforeEach(() => {
  vi.mocked(serializeItem).mockClear();
});

describe('사전 저장', () => {
  test('only the dictionary items whose object differs are serialized, read and written', async () => {
    const a = dictionary('dictionary/a.yaml', word('a', '가'));
    const b = dictionary('dictionary/b.yaml', word('b', '나'));
    const fs = recordingFileSystem({
      'dictionary/a.yaml': textOf(a, 'dictionary'),
      'dictionary/b.yaml': textOf(b, 'dictionary'),
    });
    const before = emptyModel({ dictionaries: [a, b] });
    const changed = dictionary('dictionary/b.yaml', word('b', '다'));
    ready(fs);
    await expect(
      writeChanges(fs, before, { ...before, dictionaries: [a, changed] }),
    ).resolves.toEqual({ written: ['dictionary/b.yaml'], removed: [] });
    expect(serialized()).toEqual(['dictionary/b.yaml']);
    expect(fs.calls).toEqual([
      { op: 'readText', path: 'dictionary/b.yaml' },
      { op: 'writeText', path: 'dictionary/b.yaml' },
    ]);
    expect(await fs.readText('dictionary/b.yaml')).toBe(
      textOf(changed, 'dictionary'),
    );
    expect(await fs.readText('dictionary/a.yaml')).toBe(
      textOf(a, 'dictionary'),
    );
  });

  test('a new object with the same text is read but not written', async () => {
    const a = dictionary('dictionary/a.yaml', word('a', '가'));
    const fs = recordingFileSystem({
      'dictionary/a.yaml': textOf(a, 'dictionary'),
    });
    const before = emptyModel({ dictionaries: [a] });
    ready(fs);
    await expect(
      writeChanges(fs, before, {
        ...before,
        dictionaries: [dictionary(a.file, word('a', '가'))],
      }),
    ).resolves.toEqual({ written: [], removed: [] });
    expect(fs.calls).toEqual([{ op: 'readText', path: 'dictionary/a.yaml' }]);
  });

  test('a dictionary outside the model folder is written at its path', async () => {
    for (const [dir, file] of [
      ['', '../dictionary/standard.yaml'],
      ['billing', 'dictionary/standard.yaml'],
    ] as const) {
      const old = dictionary(file, word('a', '가'));
      const fs = recordingFileSystem({ [file]: textOf(old, 'dictionary') });
      const before = emptyModel({ dir, dictionaries: [old] });
      const changed = dictionary(file, word('a', '나'));
      ready(fs);
      await expect(
        writeChanges(fs, before, { ...before, dictionaries: [changed] }),
      ).resolves.toEqual({ written: [file], removed: [] });
      expect(fs.calls).toEqual([
        { op: 'readText', path: file },
        { op: 'writeText', path: file },
      ]);
      expect(await fs.readText(file)).toBe(textOf(changed, 'dictionary'));
    }
  });

  test('a new dictionary path outside the model folder: its folder is listed, then it is read and written', async () => {
    const fs = recordingFileSystem({ 'model.yaml': MANIFEST_TEXT });
    const before = emptyModel();
    const made = dictionary('../dictionary/standard.yaml', word('a', '가'));
    ready(fs);
    await expect(
      writeChanges(fs, before, { ...before, dictionaries: [made] }),
    ).resolves.toEqual({
      written: ['../dictionary/standard.yaml'],
      removed: [],
    });
    expect(fs.calls).toEqual([
      { op: 'list', path: '../dictionary' },
      { op: 'readText', path: '../dictionary/standard.yaml' },
      { op: 'writeText', path: '../dictionary/standard.yaml' },
    ]);
    expect(await fs.readText('../dictionary/standard.yaml')).toBe(
      'words:\n  - id: a\n    name: 가\n',
    );
  });

  test('a dictionary path only before has is removed, outside the model folder too', async () => {
    for (const file of [
      'dictionary/standard.yaml',
      '../dictionary/standard.yaml',
    ]) {
      const old = dictionary(file, {});
      const fs = recordingFileSystem({ [file]: '{}\n', 'model.yaml': 'x' });
      const before = emptyModel({ dictionaries: [old] });
      ready(fs);
      await expect(
        writeChanges(fs, before, { ...before, dictionaries: [] }),
      ).resolves.toEqual({ written: [], removed: [file] });
      expect(fs.calls).toEqual([{ op: 'remove', path: file }]);
      await expect(fs.readText(file)).rejects.toThrow();
      expect(await fs.readText('model.yaml')).toBe('x');
    }
  });

  test('the manifest is neither written nor removed, changed or gone', async () => {
    const fs = recordingFileSystem({ 'model.yaml': MANIFEST_TEXT });
    const before = (await loadModel(fs, '')).model;
    const manifest = before.manifest!;
    for (const next of [
      { ...manifest, data: { ...manifest.data, name: 'X' } },
      undefined,
    ]) {
      ready(fs);
      await expect(
        writeChanges(fs, before, { ...before, manifest: next }),
      ).resolves.toEqual({ written: [], removed: [] });
      expect(fs.calls).toEqual([]);
      expect(serialized()).toEqual([]);
    }
  });

  test('a new dictionary path the adapter has already: the save is refused, nothing written', async () => {
    const fs = recordingFileSystem({
      'model.yaml': MANIFEST_TEXT,
      'dictionary/standard.yaml': 'words: []\n',
    });
    const before = emptyModel();
    ready(fs);
    await expect(
      writeChanges(fs, before, {
        ...before,
        dictionaries: [dictionary('dictionary/standard.yaml', word('a', '가'))],
      }),
    ).rejects.toThrow(
      new Error(
        'Cannot save: dictionary/standard.yaml already exists and is not part of the model',
      ),
    );
    expect(fs.paths('writeText')).toEqual([]);
    expect(await fs.readText('dictionary/standard.yaml')).toBe('words: []\n');
  });

  test('standard.yaml and Standard.yaml both dictionary items: changing one is refused by letter case', async () => {
    const upper = dictionary('dictionary/Standard.yaml', {});
    const lower = dictionary('dictionary/standard.yaml', {});
    const fs = recordingFileSystem();
    const before = emptyModel({ dictionaries: [upper, lower] });
    for (const after of [
      {
        ...before,
        dictionaries: [upper, dictionary(lower.file, word('a', '가'))],
      },
      {
        ...before,
        dictionaries: [dictionary(upper.file, word('a', '가')), lower],
      },
    ]) {
      ready(fs);
      await expect(writeChanges(fs, before, after)).rejects.toThrow(
        new Error(
          'Cannot save: dictionary/Standard.yaml and dictionary/standard.yaml differ only in letter case',
        ),
      );
      expect(fs.calls).toEqual([]);
    }
    // Untouched, the pair stays.
    ready(fs);
    await expect(writeChanges(fs, before, { ...before })).resolves.toEqual({
      written: [],
      removed: [],
    });
  });

  test('an after that changes entities only reads and serializes no dictionary', async () => {
    const fs = recordingFileSystem(exampleFiles());
    const before = (await loadModel(fs, '')).model;
    const after: Model = {
      ...before,
      entities: before.entities.map((e) =>
        e.data.id === 'order'
          ? { ...e, data: { ...e.data, definition: 'd' } }
          : e,
      ),
    };
    ready(fs);
    await expect(writeChanges(fs, before, after)).resolves.toEqual({
      written: ['entities/order.yaml'],
      removed: [],
    });
    expect(serialized()).toEqual(['entities/order.yaml']);
    for (const call of fs.calls) {
      expect(call.path.startsWith('dictionary')).toBe(false);
    }
  });
});

/** The paths a pair of small models may use: no two share a key. */
const PATHS = [
  'entities/a.yaml',
  'entities/b.yaml',
  'dictionary/c.yaml',
  'dictionary/d.yaml',
  '../shared/e.yaml',
];

type Kind = 'entity' | 'dictionary';

/** One item of a random model: where it is, which list, its data. */
interface Placed {
  file: string;
  kind: Kind;
  item: ModelItem<unknown>;
}

function randomItem(random: Random, file: string, kind: Kind): Placed {
  const n = random.int(0, 2);
  const item =
    kind === 'entity'
      ? entity(file, `e${n}`)
      : dictionary(file, n === 0 ? {} : word(`w${n}`, `단어${n}`));
  return { file, kind, item };
}

function modelOf(placed: readonly Placed[]): Model {
  const entities: ModelItem<EntityData>[] = [];
  const dictionaries: ModelItem<DictionaryData>[] = [];
  for (const one of placed) {
    if (one.kind === 'entity') entities.push(one.item as ModelItem<EntityData>);
    else dictionaries.push(one.item as ModelItem<DictionaryData>);
  }
  return emptyModel({ entities, dictionaries });
}

/** Models `before` and `after` over the paths, `after` made from `before` by random steps. */
function randomPair(random: Random): { before: Placed[]; after: Placed[] } {
  const before: Placed[] = [];
  for (const file of PATHS) {
    // Paths outside the model folder can only hold dictionaries.
    const kinds: Kind[] = file.startsWith('../')
      ? ['dictionary']
      : ['entity', 'dictionary'];
    if (random.chance(0.6))
      before.push(randomItem(random, file, random.pick(kinds)));
  }
  const after: Placed[] = [];
  for (const file of PATHS) {
    const had = before.find((one) => one.file === file);
    const kinds: Kind[] = file.startsWith('../')
      ? ['dictionary']
      : ['entity', 'dictionary'];
    const step = random.int(0, 4);
    if (step === 0) continue; // gone, or never there
    if (had && step === 1)
      after.push(had); // the same object
    else if (had && step === 2) {
      // A new object of the same data: same text.
      after.push({
        ...had,
        item: { file, data: JSON.parse(JSON.stringify(had.item.data)) },
      });
    } else after.push(randomItem(random, file, random.pick(kinds)));
  }
  return { before, after };
}

const schemaOf = (kind: Kind): SchemaName =>
  kind === 'entity' ? 'entity' : 'dictionary';

// `SAVE_SEEDS=<n>` runs seeds 1..n by hand (`SAVE_FROM=<m>` from m); the test keeps 20 fixed.
const SAVE_COUNT = Number(process.env.SAVE_SEEDS ?? 20);
const SAVE_FROM = Number(process.env.SAVE_FROM ?? 1);
const SEEDS: number[] = [];
for (let s = SAVE_FROM; s <= SAVE_COUNT; s += 1) SEEDS.push(s);

describe('사전 저장: 순진한 판정과 견주기', () => {
  test.each(SEEDS)(
    'seed %i: written and removed are those of comparing each file before and after',
    async (seed) => {
      const random = new Random(seed);
      const { before, after } = randomPair(random);
      const files: Record<string, string> = {};
      for (const one of before) {
        files[one.file] = textOf(one.item, schemaOf(one.kind));
      }
      const fs = recordingFileSystem(files);
      // The naive judgment: a path after has is written when its text is
      // not the file's; a path before had and after has not is removed.
      const written: string[] = [];
      for (const one of after) {
        if (textOf(one.item, schemaOf(one.kind)) !== files[one.file]) {
          written.push(one.file);
        }
      }
      const removed: string[] = [];
      for (const one of before) {
        if (!after.some((other) => other.file === one.file)) {
          removed.push(one.file);
        }
      }
      const result = await writeChanges(fs, modelOf(before), modelOf(after));
      expect(result).toEqual({
        written: written.sort(),
        removed: removed.sort(),
      });
      for (const one of after) {
        expect(await fs.readText(one.file)).toBe(
          textOf(one.item, schemaOf(one.kind)),
        );
      }
      for (const file of removed) {
        await expect(fs.readText(file)).rejects.toThrow();
      }
    },
  );

  test('the seeds meet every case: written, removed, kept, a new path, a path that changes its list', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS) {
      const { before, after } = randomPair(new Random(seed));
      for (const one of after) {
        const had = before.find((other) => other.file === one.file);
        if (!had) seen.add('new');
        else if (had.item === one.item) seen.add('kept');
        else if (had.kind !== one.kind) seen.add('other list');
        else seen.add('replaced');
      }
      for (const one of before) {
        if (!after.some((other) => other.file === one.file))
          seen.add('removed');
      }
    }
    expect([...seen].sort()).toEqual(
      ['kept', 'new', 'other list', 'removed', 'replaced'].sort(),
    );
  });
});

describe('사전 저장: 명령 뒤', () => {
  test('word.update on the example: the dictionary file alone is serialized, read and written; the other 28 keep their bytes', async () => {
    const files = exampleFiles();
    const fs = recordingFileSystem(files);
    const before = (await loadModel(fs, '')).model;
    const editor = createEditor(before);
    expect(
      editor.execute({
        type: 'word.update',
        id: 'cust',
        set: { definition: '사는 사람' },
      }).ok,
    ).toBe(true);
    ready(fs);
    await expect(writeChanges(fs, before, editor.model)).resolves.toEqual({
      written: [STANDARD],
      removed: [],
    });
    expect(serialized()).toEqual([STANDARD]);
    expect(fs.paths('readText')).toEqual([STANDARD]);
    expect(fs.paths('writeText')).toEqual([STANDARD]);
    const others = Object.keys(files).filter((file) => file !== STANDARD);
    expect(others).toHaveLength(28);
    for (const file of others) {
      expect(await fs.readText(file), file).toBe(files[file]);
    }
  });

  test('attribute.update on the example reads and writes no dictionary path', async () => {
    const fs = recordingFileSystem(exampleFiles());
    const before = (await loadModel(fs, '')).model;
    const editor = createEditor(before);
    expect(
      editor.execute({
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { definition: '주문한 때' },
      }).ok,
    ).toBe(true);
    ready(fs);
    await expect(writeChanges(fs, before, editor.model)).resolves.toEqual({
      written: ['entities/order.yaml'],
      removed: [],
    });
    for (const call of fs.calls) {
      expect(call.path.startsWith('dictionary')).toBe(false);
    }
  });

  test('word.create on an empty model writes the new file; after undo the save removes it', async () => {
    const fs = recordingFileSystem({ 'model.yaml': MANIFEST_TEXT });
    const start = (await loadModel(fs, '')).model;
    const editor = createEditor(start);
    expect(editor.execute({ type: 'word.create', name: '고객' }).ok).toBe(true);
    const middle = editor.model;
    await expect(writeChanges(fs, start, middle)).resolves.toEqual({
      written: [STANDARD],
      removed: [],
    });
    const reloaded = await loadModel(fs, '');
    expect(reloaded.issues).toEqual([]);
    expect(serializeModel(reloaded.model)).toEqual(serializeModel(middle));
    expect(editor.undo().ok).toBe(true);
    await expect(writeChanges(fs, middle, editor.model)).resolves.toEqual({
      written: [],
      removed: [STANDARD],
    });
    await expect(fs.readText(STANDARD)).rejects.toThrow();
  });

  test('a new dictionary file the adapter has already: the save after word.create is refused', async () => {
    const fs = recordingFileSystem({
      'model.yaml': MANIFEST_TEXT,
      [STANDARD]: 'x: 1\n',
    });
    // The file breaks the schema, so loadModel leaves it out of the model.
    const loaded = await loadModel(fs, '');
    expect(loaded.model.dictionaries).toEqual([]);
    const editor = createEditor(loaded.model);
    expect(editor.execute({ type: 'word.create', name: '고객' }).ok).toBe(true);
    await expect(writeChanges(fs, loaded.model, editor.model)).rejects.toThrow(
      new Error(
        `Cannot save: ${STANDARD} already exists and is not part of the model`,
      ),
    );
    expect(await fs.readText(STANDARD)).toBe('x: 1\n');
  });

  test('a dictionary at ../dictionary/standard.yaml: the command writes that path', async () => {
    const file = '../dictionary/standard.yaml';
    const fs = recordingFileSystem({
      'model.yaml': `${MANIFEST_TEXT}dictionaries:\n  - ../dictionary\n`,
      [file]: 'words:\n  - id: a\n    name: 가\n',
    });
    const before = (await loadModel(fs, '')).model;
    expect(before.dictionaries.map((d) => d.file)).toEqual([file]);
    const editor = createEditor(before);
    expect(
      editor.execute({ type: 'word.update', id: 'a', set: { name: '나' } }).ok,
    ).toBe(true);
    ready(fs);
    await expect(writeChanges(fs, before, editor.model)).resolves.toEqual({
      written: [file],
      removed: [],
    });
    expect(await fs.readText(file)).toBe('words:\n  - id: a\n    name: 나\n');
  });

  test('standard.yaml and Standard.yaml both dictionary items: the save after a command on one is refused by letter case', async () => {
    const before = emptyModel({
      dictionaries: [
        dictionary('dictionary/Standard.yaml', word('a', '가')),
        dictionary('dictionary/standard.yaml', word('b', '나')),
      ],
    });
    const editor = createEditor(before);
    expect(
      editor.execute({ type: 'word.update', id: 'b', set: { name: '다' } }).ok,
    ).toBe(true);
    const fs = recordingFileSystem();
    await expect(writeChanges(fs, before, editor.model)).rejects.toThrow(
      new Error(
        'Cannot save: dictionary/Standard.yaml and dictionary/standard.yaml differ only in letter case',
      ),
    );
    expect(fs.calls).toEqual([]);
  });
});
