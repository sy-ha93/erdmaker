import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { exampleFiles, type Files, replaceOnce } from '../testing/example.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { exportDdlProject } from './ddl.js';
import { validateProject } from './validate.js';

const GOLDEN_POSTGRESQL = readFileSync(
  new URL('../ddl/golden/shop.postgresql.sql', import.meta.url),
  'utf8',
);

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

/** The result without the `ddl` keys. */
function withoutDdl<T extends { models: object[] }>(result: T) {
  return {
    ...result,
    models: result.models.map((model) => {
      const out: Record<string, unknown> = { ...model };
      delete out.ddl;
      return out;
    }),
  };
}

describe('export ddl: exportDdlProject', () => {
  test('the example: the result of validateProject, and the export of the model', async () => {
    const fs = createMemoryFileSystem(exampleFiles());
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    expect(withoutDdl(result)).toEqual(await validateProject(fs, ''));
    expect(result.models).toHaveLength(1);
    const loaded = await loadModel(fs, '');
    expect(result.models[0]!.ddl).toEqual(
      exportDdl(loaded.model, ddlDialects.postgresql, loaded.positions),
    );
    expect(result.models[0]!.ddl).toEqual({
      text: GOLDEN_POSTGRESQL,
      issues: [],
      counts: {
        tables: 10,
        columns: 35,
        primaryKeys: 10,
        uniqueKeys: 3,
        indexes: 1,
        foreignKeys: 12,
      },
    });
  });

  test('the dialect given is the one used', async () => {
    const fs = createMemoryFileSystem(exampleFiles());
    const result = await exportDdlProject(fs, '', ddlDialects.mysql);
    const loaded = await loadModel(fs, '');
    expect(result.models[0]!.ddl).toEqual(
      exportDdl(loaded.model, ddlDialects.mysql, loaded.positions),
    );
    expect(result.models[0]!.ddl!.text.split('\n')[2]).toBe(
      '-- dialect: mysql',
    );
  });

  test('a project: an export only for the models without errors of their own; the key is absent for the others', async () => {
    const fs = createMemoryFileSystem({
      ...under('a', broken(withId('a'))),
      ...under('b', withId('b')),
    });
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    expect(withoutDdl(result)).toEqual(await validateProject(fs, ''));
    const [a, b] = result.models;
    expect(a!.dir).toBe('a');
    expect('ddl' in a!).toBe(false);
    expect(b!.dir).toBe('b');
    const loaded = await loadModel(fs, 'b');
    expect(b!.ddl).toEqual(
      exportDdl(loaded.model, ddlDialects.postgresql, loaded.positions),
    );
    expect(b!.ddl!.issues).toEqual([]);
    expect(b!.ddl!.text.split('\n')[1]).toBe('-- model: b');
  });

  test('a model whose file loadModel left out (a syntax error) has no export', async () => {
    const fs = createMemoryFileSystem({
      ...exampleFiles(),
      'entities/broken.yaml': 'id: broken\nname: [\n',
    });
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    expect(withoutDdl(result)).toEqual(await validateProject(fs, ''));
    expect(result.models[0]!.issues.map((issue) => issue.rule)).toContain(
      'syntax',
    );
    expect('ddl' in result.models[0]!).toBe(false);
  });

  test('a model with warnings only has its export', async () => {
    const fs = createMemoryFileSystem(
      replaceOnce(
        exampleFiles(),
        'entities/tag.yaml',
        'id: tag\n',
        'id: tag\n# a comment\n',
      ),
    );
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    expect(result.models[0]!.issues.map((issue) => issue.severity)).toEqual([
      'warning',
    ]);
    expect(result.models[0]!.ddl!.text).toBe(GOLDEN_POSTGRESQL);
  });

  test('two models of one id: P01 does not take the exports away', async () => {
    const fs = createMemoryFileSystem({
      ...under('a', exampleFiles()),
      ...under('b', exampleFiles()),
    });
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    expect(result.issues.map((issue) => issue.rule)).toEqual(['P01', 'P01']);
    expect(withoutDdl(result)).toEqual(await validateProject(fs, ''));
    for (const model of result.models) {
      expect(model.ddl?.counts.tables).toBe(10);
    }
  });

  test('the positions of loadModel are given: an export issue has the line and column of its path', async () => {
    const files = replaceOnce(
      exampleFiles(),
      'entities/product.yaml',
      '    domain: number\n    nullable: false\n    physical:\n      name: PROD_NO\n',
      '    domain: number\n    physical:\n      name: PROD_NO\n',
    );
    const fs = createMemoryFileSystem(files);
    const result = await exportDdlProject(fs, '', ddlDialects.postgresql);
    const loaded = await loadModel(fs, '');
    const at = loaded.positions
      .get('entities/product.yaml')!
      .get('/attributes/0')!;
    expect(result.models[0]!.ddl!.issues).toEqual([
      {
        code: 'nullable-primary-key',
        severity: 'warning',
        file: 'entities/product.yaml',
        path: '/attributes/0',
        line: at.line,
        column: at.column,
        message:
          'attribute "prod_no" of entity "product": in the primary key but allows NULL; exported as NOT NULL',
      },
    ]);
  });

  test('each file is read once', async () => {
    const files = { ...under('a', exampleFiles()), ...under('b', withId('b')) };
    const fs = recordingFileSystem(files);
    await exportDdlProject(fs, '', ddlDialects.postgresql);
    const reads = fs.paths('readText');
    expect([...reads].sort()).toEqual(Object.keys(files).sort());
  });

  test('a failure of the adapter rejects', async () => {
    const fs = recordingFileSystem(exampleFiles());
    fs.faults.read.add('entities/tag.yaml');
    await expect(
      exportDdlProject(fs, '', ddlDialects.postgresql),
    ).rejects.toThrow('EACCES');
  });
});
