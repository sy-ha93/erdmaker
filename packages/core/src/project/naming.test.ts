import { describe, expect, test } from 'vitest';
import { checkNaming } from '../command/dictionary/naming.js';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { exampleFiles, type Files, replaceOnce } from '../testing/example.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { checkNamingProject } from './naming.js';
import { validateProject } from './validate.js';

/** `files` moved into the folder `dir`. */
function under(dir: string, files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => [`${dir}/${path}`, text]),
  );
}

const withId = (id: string, files: Files = exampleFiles()) =>
  replaceOnce(files, 'model.yaml', 'id: shop\n', `id: ${id}\n`);

/** The example with a rule error (`R02`) in `entities/tag.yaml`. */
const broken = (files: Files = exampleFiles()) =>
  replaceOnce(
    files,
    'entities/tag.yaml',
    '    domain: name\n',
    '    domain: namex\n',
  );

/** The result without the `naming` keys. */
function withoutNaming<T extends { models: object[] }>(result: T) {
  return {
    ...result,
    models: result.models.map((model) => {
      const out: Record<string, unknown> = { ...model };
      delete out.naming;
      return out;
    }),
  };
}

describe('check-naming: checkNamingProject', () => {
  test('the example: the result of validateProject, and the naming report of the model', async () => {
    const fs = createMemoryFileSystem(exampleFiles());
    const result = await checkNamingProject(fs, '');
    expect(withoutNaming(result)).toEqual(await validateProject(fs, ''));
    const loaded = await loadModel(fs, '');
    expect(result.models).toHaveLength(1);
    expect(result.models[0]!.naming).toEqual(
      checkNaming(loaded.model, loaded.positions),
    );
    expect(result.models[0]!.naming).toMatchObject({
      checked: 27,
      compliant: 4,
      unassessable: 0,
      rate: 14.8,
    });
    expect(result.models[0]!.naming!.violations[0]).toMatchObject({
      file: 'entities/address.yaml',
      path: '/attributes/0/name',
      line: 7,
      column: 5,
    });
  });

  test('a project: a naming report only for the models without errors of their own; the key is absent for the others', async () => {
    const fs = createMemoryFileSystem({
      ...under('a', broken(withId('a'))),
      ...under('b', withId('b')),
    });
    const result = await checkNamingProject(fs, '');
    expect(withoutNaming(result)).toEqual(await validateProject(fs, ''));
    const [a, b] = result.models;
    expect(a!.dir).toBe('a');
    expect('naming' in a!).toBe(false);
    expect(b!.dir).toBe('b');
    const loaded = await loadModel(fs, 'b');
    expect(b!.naming).toEqual(checkNaming(loaded.model, loaded.positions));
    expect(b!.naming!.violations[0]!.file).toBe('b/entities/address.yaml');
  });

  test('two models of one id: P01 does not take the naming reports away', async () => {
    const fs = createMemoryFileSystem({
      ...under('a', exampleFiles()),
      ...under('b', exampleFiles()),
    });
    const result = await checkNamingProject(fs, '');
    expect(result.issues.map((issue) => issue.rule)).toEqual(['P01', 'P01']);
    expect(withoutNaming(result)).toEqual(await validateProject(fs, ''));
    for (const model of result.models) {
      expect(model.naming?.checked).toBe(27);
    }
  });

  test('each file is read once', async () => {
    const files = { ...under('a', exampleFiles()), ...under('b', withId('b')) };
    const fs = recordingFileSystem(files);
    await checkNamingProject(fs, '');
    const reads = fs.paths('readText');
    expect([...reads].sort()).toEqual(Object.keys(files).sort());
  });

  test('a failure of the adapter rejects', async () => {
    const fs = recordingFileSystem(exampleFiles());
    fs.faults.read.add('entities/tag.yaml');
    await expect(checkNamingProject(fs, '')).rejects.toThrow('EACCES');
  });
});
