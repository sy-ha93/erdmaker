import { readdir, readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build, type Plugin, type Rolldown } from 'vite';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

const CORE_DIR = fileURLToPath(new URL('../../core/', import.meta.url));
const EXAMPLE_DIR = fileURLToPath(
  new URL('../../../format/v0/examples/shop/', import.meta.url),
);
const GOLDEN_POSTGRESQL = fileURLToPath(
  new URL('../../core/src/ddl/golden/shop.postgresql.sql', import.meta.url),
);

/** Fails the build on any import of a Node built-in module, with or without `node:`. */
const blockNodeBuiltins = (): Plugin => ({
  name: 'block-node-builtins',
  enforce: 'pre',
  resolveId(id) {
    const name = id.startsWith('node:') ? id : id.split('/')[0];
    if (id.startsWith('node:') || builtinModules.includes(name ?? id)) {
      this.error(`Node built-in imported: ${id}`);
    }
    return null;
  },
});

/** `entry` and what it imports as one IIFE that sets the global `erdcore`. */
async function bundle(root: string, entry: string): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    root,
    publicDir: false,
    plugins: [blockNodeBuiltins()],
    build: {
      write: false,
      minify: false,
      lib: { entry, formats: ['iife'], name: 'erdcore', fileName: 'core' },
    },
  });
  const outputs = (
    Array.isArray(result) ? result : [result]
  ) as Rolldown.RolldownOutput[];
  const chunks = outputs.flatMap((out) =>
    out.output.filter((item) => item.type === 'chunk'),
  );
  expect(chunks).toHaveLength(1);
  return chunks[0]!.code;
}

/** Every file of the example, `path → text`, paths relative to the model folder. */
async function exampleFiles(): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(EXAMPLE_DIR, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(EXAMPLE_DIR.length)] = await readFile(path, 'utf8');
  }
  return files;
}

let base = '';

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'erdmaker-bundle-'));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

describe('브라우저 번들', () => {
  test(
    'the built core runs as one bundle where only console is global',
    { timeout: 60_000 },
    async () => {
      const code = await bundle(CORE_DIR, join(CORE_DIR, 'dist/index.js'));
      const files = await exampleFiles();
      expect(Object.keys(files)).toHaveLength(29);

      const context = vm.createContext({ console });
      vm.runInContext(code, context);
      expect(
        vm.runInContext(
          '[typeof process, typeof require, typeof Buffer, typeof erdcore.validateProject]',
          context,
        ),
      ).toEqual(['undefined', 'undefined', 'undefined', 'function']);

      context.filesJson = JSON.stringify(files);
      // Results are objects of the context's realm: they come out as JSON text.
      const result = (await vm.runInContext(
        `(async () => {
          const fs = erdcore.createMemoryFileSystem(JSON.parse(filesJson));
          return JSON.stringify(await erdcore.validateProject(fs, ''));
        })()`,
        context,
      )) as string;
      expect(JSON.parse(result)).toEqual({
        issues: [],
        models: [
          {
            dir: '',
            issues: [],
            counts: {
              entities: 10,
              relationships: 11,
              subtypes: 1,
              subjectAreas: 3,
              layouts: 2,
              words: 5,
              terms: 4,
              domains: 8,
            },
          },
        ],
      });

      // The command is made inside the context: the editor refuses objects of another realm.
      const edited = (await vm.runInContext(
        `(async () => {
          const fs = erdcore.createMemoryFileSystem(JSON.parse(filesJson));
          const loaded = (await erdcore.loadModel(fs, '')).model;
          const editor = erdcore.createEditor(loaded);
          const result = editor.execute({ type: 'entity.create', name: '배송' });
          const saved = await erdcore.writeChanges(fs, loaded, editor.model);
          const project = await erdcore.validateProject(fs, '');
          return JSON.stringify({ ok: result.ok, id: result.id, saved, project });
        })()`,
        context,
      )) as string;
      const { ok, id, saved, project } = JSON.parse(edited);
      expect([ok, id]).toEqual([true, 'baesong']);
      expect(saved).toEqual({
        written: ['entities/baesong.yaml'],
        removed: [],
      });
      expect(project.issues).toEqual([]);
      expect(project.models).toHaveLength(1);
      expect(project.models[0].issues).toEqual([]);
      expect(project.models[0].counts.entities).toBe(11);

      // F04: rolenameNeeds, a relationship made, and a parent key attribute
      // renamed that its child follows, all inside the bundle.
      const linked = (await vm.runInContext(
        `(async () => {
          const fs = erdcore.createMemoryFileSystem(JSON.parse(filesJson));
          const loaded = (await erdcore.loadModel(fs, '')).model;
          const link = { parent: 'tag', child: 'category', kind: 'non-identifying' };
          const needs = erdcore.rolenameNeeds(loaded, link);
          const editor = erdcore.createEditor(loaded);
          const made = editor.execute({ type: 'relationship.create', ...link });
          const renamed = editor.execute({
            type: 'attribute.update', entity: 'tag', id: 'tag_no', set: { name: '태그 번호' },
          });
          const child = editor.model.entities.find((one) => one.data.id === 'category').data;
          const target = child.attributes.find((one) => one.id === 'tag_no');
          return JSON.stringify({
            needs, made: [made.ok, made.id, made.issues], renamed: [renamed.ok, renamed.issues], target,
          });
        })()`,
        context,
      )) as string;
      const followed = JSON.parse(linked);
      expect(followed.needs).toEqual([{ attribute: 'tag_no', needed: false }]);
      expect(followed.made).toEqual([true, 'tag_category', []]);
      expect(followed.renamed).toEqual([true, []]);
      expect(followed.target).toMatchObject({
        id: 'tag_no',
        name: '태그 번호',
        migratedFrom: [{ relationship: 'tag_category', attribute: 'tag_no' }],
      });

      // F06: the example exported with a built-in dialect inside the bundle.
      const exported = (await vm.runInContext(
        `(async () => {
          const fs = erdcore.createMemoryFileSystem(JSON.parse(filesJson));
          const loaded = (await erdcore.loadModel(fs, '')).model;
          return JSON.stringify(erdcore.exportDdl(loaded, erdcore.ddlDialects.postgresql));
        })()`,
        context,
      )) as string;
      expect(JSON.parse(exported)).toEqual({
        text: await readFile(GOLDEN_POSTGRESQL, 'utf8'),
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

      // F07 FR-15: the import runs in the bundle, and its model exports the golden DDL again.
      context.goldenJson = JSON.stringify(
        await readFile(GOLDEN_POSTGRESQL, 'utf8'),
      );
      const imported = (await vm.runInContext(
        `(async () => {
          const result = erdcore.importDdl(JSON.parse(goldenJson), 'postgresql', { modelId: 'shop' });
          const again = erdcore.exportDdl(result.model, erdcore.ddlDialects.postgresql);
          return JSON.stringify({ issues: result.issues, entities: result.counts.entities, again });
        })()`,
        context,
      )) as string;
      const reimported = JSON.parse(imported);
      expect(reimported.issues).toEqual([]);
      expect(reimported.entities).toBe(10);
      expect(reimported.again.issues).toEqual([]);
      expect(reimported.again.text).toBe(
        await readFile(GOLDEN_POSTGRESQL, 'utf8'),
      );
    },
  );

  test.each([
    ['node:fs', "export { readFileSync } from 'node:fs';"],
    ['path', "export { join } from 'path';"],
    ['fs/promises', "export { readFile } from 'fs/promises';"],
  ])(
    'the plugin fails the build of an entry that imports %s',
    { timeout: 60_000 },
    async (module, line) => {
      const dir = await mkdtemp(join(base, 'entry-'));
      const entry = join(dir, 'entry.js');
      await writeFile(entry, `${line}\n`);
      await expect(bundle(dir, entry)).rejects.toThrow(
        `Node built-in imported: ${module}`,
      );
    },
  );
});
