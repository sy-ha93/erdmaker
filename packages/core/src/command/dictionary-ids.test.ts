import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import {
  dictionaryItem,
  dictionaryModel,
  manifestNaming,
  STANDARD,
} from '../testing/dictionary-models.js';
import {
  changed,
  openFiles,
  openModel,
  refused,
} from '../testing/dictionary-scenario.js';
import { EMPTY_MANIFEST, entityItem } from '../testing/editing.js';

/** The files of an empty model whose manifest names these dictionary folders. */
function emptyWith(
  folders: readonly string[],
  dir = '',
): Record<string, string> {
  const lines = folders.map((folder) => `  - ${JSON.stringify(folder)}`);
  const text = `${EMPTY_MANIFEST}dictionaries:${folders.length === 0 ? ' []' : ''}\n${lines.join('\n')}${lines.length > 0 ? '\n' : ''}`;
  return { [dir === '' ? 'model.yaml' : `${dir}/model.yaml`]: text };
}

const BROKEN = 'The command would break the model: ';

const cust = { type: 'word.create', name: '고객', abbreviation: 'CUST' };

/** The id a command makes on an empty model. */
async function madeId(command: object): Promise<string | undefined> {
  const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
  return (await changed(session, command)).id;
}

describe('사전의 ID와 파일', () => {
  test('word.create on an empty model: id cust, one new dictionary item dictionary/standard.yaml', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    const result = await changed(session, cust);
    expect(result.id).toBe('cust');
    expect(session.editor.model.dictionaries).toEqual([
      {
        file: STANDARD,
        data: { words: [{ id: 'cust', name: '고객', abbreviation: 'CUST' }] },
      },
    ]);
    expect(await session.fs.readText(STANDARD)).toBe(
      'words:\n  - id: cust\n    name: 고객\n    abbreviation: CUST\n',
    );
  });

  test('the same word.create again is cust_2; an id cust given is id-taken', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    await changed(session, cust);
    expect((await changed(session, cust)).id).toBe('cust_2');
    refused(
      session,
      { ...cust, id: 'cust' },
      'id-taken',
      'word id "cust" is already used',
    );
    // In one batch: the suffixes go on.
    const fresh = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    const batch = await changed(fresh, {
      type: 'batch',
      commands: [cust, cust, cust],
    });
    expect(batch.ids).toEqual(['cust', 'cust_2', 'cust_3']);
  });

  test('the material of a word: abbreviation, then englishName, then name, the first whose slug is not empty', async () => {
    expect(
      await madeId({
        type: 'word.create',
        name: '고객',
        englishName: 'customer',
      }),
    ).toBe('customer');
    expect(await madeId({ type: 'word.create', name: '고객' })).toBe('gogaek');
    expect(await madeId({ type: 'word.create', name: '!!!' })).toBe('word');
    expect(
      await madeId({
        type: 'word.create',
        name: '고객',
        abbreviation: '!!!',
        englishName: 'customer',
      }),
    ).toBe('customer');
    expect(
      await madeId({
        type: 'word.create',
        name: '고객',
        abbreviation: '!!!',
        englishName: '!!!',
      }),
    ).toBe('gogaek');
    // The abbreviation wins over the English name.
    expect(
      await madeId({
        type: 'word.create',
        name: '고객',
        abbreviation: 'CUST',
        englishName: 'customer',
      }),
    ).toBe('cust');
  });

  test('the material of a term: physicalName, then name; of a domain: name', async () => {
    expect(
      await madeId({
        type: 'term.create',
        name: '고객번호',
        physicalName: 'CUST_NO',
      }),
    ).toBe('cust_no');
    expect(await madeId({ type: 'term.create', name: '고객번호' })).toBe(
      'gogaekbeonho',
    );
    expect(
      await madeId({ type: 'term.create', name: '!!!', physicalName: '???' }),
    ).toBe('term');
    expect(
      await madeId({
        type: 'domain.create',
        name: '번호',
        dataType: { base: 'integer' },
      }),
    ).toBe('beonho');
    expect(
      await madeId({
        type: 'domain.create',
        name: '!!!',
        dataType: { base: 'integer' },
      }),
    ).toBe('domain');
  });

  test('a word, a term and a domain may be given the same id: three namespaces', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    const result = await changed(session, {
      type: 'batch',
      commands: [
        { type: 'word.create', id: 'x', name: '가' },
        { type: 'term.create', id: 'x', name: '가' },
        {
          type: 'domain.create',
          id: 'x',
          name: '가',
          dataType: { base: 'integer' },
        },
      ],
    });
    expect(result.ids).toEqual(['x', 'x', 'x']);
    refused(
      session,
      { type: 'term.create', id: 'x', name: '나' },
      'id-taken',
      'term id "x" is already used',
    );
    refused(
      session,
      {
        type: 'domain.create',
        id: 'x',
        name: '나',
        dataType: { base: 'integer' },
      },
      'id-taken',
      'domain id "x" is already used',
    );
  });

  test('billing with dictionaries [../dictionary]: the new file is dictionary/standard.yaml', async () => {
    const session = await openFiles(emptyWith(['../dictionary'], 'billing'), {
      dir: 'billing',
    });
    await changed(session, cust);
    expect(session.editor.model.dictionaries.map((d) => d.file)).toEqual([
      STANDARD,
    ]);
    expect(session.fs.paths('writeText')).toEqual([STANDARD]);
  });

  test('the opened folder with dictionaries [../dictionary]: the new file is ../dictionary/standard.yaml', async () => {
    const session = await openFiles(emptyWith(['../dictionary']));
    await changed(session, cust);
    expect(session.editor.model.dictionaries.map((d) => d.file)).toEqual([
      '../dictionary/standard.yaml',
    ]);
  });

  test('no dictionary folder: not-found', async () => {
    for (const folders of [[], ['/abs/dictionary']]) {
      const session = await openFiles(emptyWith(folders));
      refused(
        session,
        cust,
        'not-found',
        'the model has no dictionary folder for a new dictionary file',
      );
    }
  });

  test('the first dictionary folder is the one: a second one is not looked at', async () => {
    const session = await openFiles(emptyWith(['dict-a', 'dict-b']));
    await changed(session, cust);
    expect(session.editor.model.dictionaries.map((d) => d.file)).toEqual([
      'dict-a/standard.yaml',
    ]);
  });

  test('a reserved path, or one in use, is not free: standard_2.yaml, standard_3.yaml', async () => {
    const one = await openFiles(
      { 'model.yaml': EMPTY_MANIFEST },
      { reservedFiles: [STANDARD] },
    );
    await changed(one, cust);
    expect(one.editor.model.dictionaries.map((d) => d.file)).toEqual([
      'dictionary/standard_2.yaml',
    ]);
    // By key: another letter case of a reserved path is the same path.
    const two = await openFiles(
      { 'model.yaml': EMPTY_MANIFEST },
      {
        reservedFiles: [
          'Dictionary/Standard.yaml',
          'dictionary/standard_2.yaml',
        ],
      },
    );
    await changed(two, cust);
    expect(two.editor.model.dictionaries.map((d) => d.file)).toEqual([
      'dictionary/standard_3.yaml',
    ]);
  });

  test('a path an item of another list holds is in use: standard_2.yaml', () => {
    const session = openModel(
      dictionaryModel([], {
        entities: [entityItem('e', {}, 'dictionary/standard.yaml')],
      }),
    );
    expect(session.editor.execute(cust).ok).toBe(true);
    expect(session.editor.model.dictionaries.map((d) => d.file)).toEqual([
      'dictionary/standard_2.yaml',
    ]);
  });

  test('an entry that does not read takes no id: the same id is made, not id-taken', () => {
    for (const command of [cust, { ...cust, id: 'cust' }]) {
      const session = openModel(
        dictionaryModel([
          dictionaryItem('dictionary/a.yaml', { words: [{ id: 'cust' }] }),
        ]),
      );
      expect(session.editor.execute(command)).toMatchObject({
        ok: true,
        id: 'cust',
      });
    }
  });

  test('an initial path that differs only by key is not free, though its item is gone', () => {
    // A hand-made model whose entity sits at dictionary/STANDARD.yaml.
    const session = openModel(
      dictionaryModel([], {
        entities: [entityItem('e', {}, 'dictionary/STANDARD.yaml')],
      }),
    );
    const result = session.editor.execute({
      type: 'batch',
      commands: [{ type: 'entity.delete', id: 'e' }, cust],
    });
    expect(result.ok).toBe(true);
    expect(session.editor.model.dictionaries.map((d) => d.file)).toEqual([
      'dictionary/standard_2.yaml',
    ]);
  });

  test('with words in a.yaml and terms in b.yaml each kind goes to the first item that has its list, else the first', () => {
    const model = dictionaryModel([
      dictionaryItem('dictionary/a.yaml', { words: [{ id: 'a', name: '가' }] }),
      dictionaryItem('dictionary/b.yaml', { terms: [{ id: 'b', name: '나' }] }),
    ]);
    const session = openModel(model);
    const result = session.editor.execute({
      type: 'batch',
      commands: [
        { type: 'word.create', name: '다', abbreviation: 'C' },
        { type: 'term.create', name: '라', physicalName: 'D' },
        { type: 'domain.create', name: '마', dataType: { base: 'integer' } },
        {
          type: 'word.create',
          name: '바',
          abbreviation: 'F',
          file: 'dictionary/b.yaml',
        },
        // Both have words now: the first of them.
        { type: 'word.create', name: '사', abbreviation: 'G' },
      ],
    });
    expect(result.ok).toBe(true);
    expect(session.editor.model.dictionaries).toEqual([
      {
        file: 'dictionary/a.yaml',
        data: {
          words: [
            { id: 'a', name: '가' },
            { id: 'c', name: '다', abbreviation: 'C' },
            { id: 'g', name: '사', abbreviation: 'G' },
          ],
          domains: [{ id: 'ma', name: '마', type: { base: 'integer' } }],
        },
      },
      {
        file: 'dictionary/b.yaml',
        data: {
          terms: [
            { id: 'b', name: '나' },
            { id: 'd', name: '라', physicalName: 'D' },
          ],
          words: [{ id: 'f', name: '바', abbreviation: 'F' }],
        },
      },
    ]);
  });

  test('an empty list is a list: the first item that has one, even empty, takes the entry', () => {
    const session = openModel(
      dictionaryModel([
        dictionaryItem('dictionary/a.yaml', { terms: [] }),
        dictionaryItem('dictionary/b.yaml', { words: [] }),
      ]),
    );
    expect(session.editor.execute(cust).ok).toBe(true);
    expect(session.editor.model.dictionaries[1]!.data).toEqual({
      words: [{ id: 'cust', name: '고객', abbreviation: 'CUST' }],
    });
  });

  test('a file the model has not is not-found, by exact text', () => {
    const session = openModel(
      dictionaryModel([dictionaryItem('dictionary/a.yaml', { words: [] })]),
    );
    for (const file of ['dictionary/c.yaml', 'dictionary/A.yaml', 'a.yaml']) {
      refused(
        session,
        { ...cust, file },
        'not-found',
        `dictionary file "${file}" is not in the model`,
      );
    }
  });

  test('a new file inside a folder of another kind: validation, the model the very same', async () => {
    for (const [folders, dir, file, folder] of [
      [['entities'], '', 'entities/standard.yaml', 'entities'],
      [['entities/dict'], '', 'entities/dict/standard.yaml', 'entities'],
      [['Layouts'], '', 'Layouts/standard.yaml', 'layouts'],
      [['relationships'], '', 'relationships/standard.yaml', 'relationships'],
      [
        ['subject-areas/x'],
        '',
        'subject-areas/x/standard.yaml',
        'subject-areas',
      ],
      [
        ['subtypes'],
        'billing',
        'billing/subtypes/standard.yaml',
        'billing/subtypes',
      ],
    ] as const) {
      const session = await openFiles(emptyWith(folders, dir), { dir });
      expect(session.editor.issues).toEqual([]);
      const refusal = refused(
        session,
        cust,
        'validation',
        `${BROKEN}dictionary file "${file}" cannot be created: it is inside the folder ${folder}, whose files are read as another kind`,
      );
      expect(refusal.issues).toEqual([]);
    }
  });

  test('a dictionary folder that is the model folder or holds it: validation', async () => {
    for (const [folders, dir, file, folder] of [
      [['.'], '', 'standard.yaml', '.'],
      [['..'], 'billing', 'standard.yaml', '.'],
      [['..'], '', '../standard.yaml', '..'],
      [['../..'], 'billing', '../standard.yaml', '..'],
      [['.'], 'billing', 'billing/standard.yaml', 'billing'],
      [['../Billing'], 'billing', 'Billing/standard.yaml', 'Billing'],
    ] as const) {
      const session = openModel(
        dictionaryModel([], { dir, manifest: manifestNaming(folders, dir) }),
      );
      refused(
        session,
        cust,
        'validation',
        `${BROKEN}dictionary file "${file}" cannot be created: the dictionary folder ${folder} holds the model folder`,
      );
    }
  });

  test('entities-old is no folder of another kind: the file is made, saved, and loads back with no issue', async () => {
    const session = await openFiles(emptyWith(['entities-old']));
    await changed(session, cust);
    const reloaded = await loadModel(session.fs, '');
    expect(reloaded.issues).toEqual([]);
    expect(reloaded.model.dictionaries.map((d) => d.file)).toEqual([
      'entities-old/standard.yaml',
    ]);
  });

  test('an existing dictionary item inside entities/ takes the entry: no folder is looked at', () => {
    const session = openModel(
      dictionaryModel([dictionaryItem('entities/d.yaml', { words: [] })], {
        manifest: manifestNaming(['entities']),
      }),
    );
    expect(session.editor.execute(cust).ok).toBe(true);
    expect(session.editor.model.dictionaries).toEqual([
      {
        file: 'entities/d.yaml',
        data: { words: [{ id: 'cust', name: '고객', abbreviation: 'CUST' }] },
      },
    ]);
  });
});

describe('사전의 ID와 파일: 생성이 담는 것', () => {
  test('each create keeps every field it is given, and only those', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    const ext = { note: [1, { deep: true }] };
    await changed(session, {
      type: 'batch',
      commands: [
        {
          type: 'word.create',
          name: '고객',
          englishName: 'customer',
          abbreviation: 'CUST',
          definition: '물건을 사는 사람',
          classifier: false,
          synonyms: ['손님'],
          forbiddenWords: ['회원'],
          ext,
        },
        {
          type: 'domain.create',
          id: 'code',
          name: '코드',
          dataType: { base: 'string', length: 2 },
          category: '코드',
          physicalTypes: { postgresql: 'char(2)' },
          validValues: [{ value: 'A', meaning: '가' }],
          default: 'A',
          definition: '두 글자 코드',
          ext,
        },
        {
          type: 'term.create',
          name: '고객코드',
          words: ['cust', 'cust'],
          physicalName: 'CUST_CD',
          domain: 'code',
          definition: '고객의 코드',
          synonyms: ['손님코드'],
          ext,
        },
      ],
    });
    expect(session.editor.model.dictionaries[0]!.data).toEqual({
      words: [
        {
          id: 'cust',
          name: '고객',
          englishName: 'customer',
          abbreviation: 'CUST',
          definition: '물건을 사는 사람',
          classifier: false,
          synonyms: ['손님'],
          forbiddenWords: ['회원'],
          ext,
        },
      ],
      domains: [
        {
          id: 'code',
          name: '코드',
          type: { base: 'string', length: 2 },
          category: '코드',
          physicalTypes: { postgresql: 'char(2)' },
          validValues: [{ value: 'A', meaning: '가' }],
          default: 'A',
          definition: '두 글자 코드',
          ext,
        },
      ],
      terms: [
        {
          id: 'cust_cd',
          name: '고객코드',
          words: ['cust', 'cust'],
          physicalName: 'CUST_CD',
          domain: 'code',
          definition: '고객의 코드',
          synonyms: ['손님코드'],
          ext,
        },
      ],
    });
  });

  test('a create with its name only holds the id and the name', async () => {
    const session = await openFiles({ 'model.yaml': EMPTY_MANIFEST });
    await changed(session, {
      type: 'batch',
      commands: [
        { type: 'word.create', name: '가' },
        { type: 'term.create', name: '나' },
        { type: 'domain.create', name: '다', dataType: { base: 'date' } },
      ],
    });
    expect(session.editor.model.dictionaries[0]!.data).toEqual({
      words: [{ id: 'ga', name: '가' }],
      terms: [{ id: 'na', name: '나' }],
      domains: [{ id: 'da', name: '다', type: { base: 'date' } }],
    });
  });
});
