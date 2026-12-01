import {
  FileNotFoundError,
  listReservedFiles,
  loadModel,
  validateModel,
  type FileSystemAdapter,
} from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  withFile,
  withoutFile,
  type Files,
} from '../testing/files.js';
import {
  brokenManifestA,
  changesetFile,
  emptyFs,
  handChangeset,
  over,
  twoCopies,
  twoCopiesFiles,
  unreadableEntityFiles,
} from '../testing/fixtures.js';
import { guardAdapter } from './changeset/store.js';
import { openModel, pickModel, viewOf } from './model.js';

const D6_ID = '20261201t093012z-3f9a1c';
const SHOP = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** The example with the changeset of appendix D.6 pending. */
const withD6 = (files: Files = exampleCopy(), modelDir = ''): Files =>
  withFile(files, changesetFile(D6_ID, modelDir), D6_TEXT);

/** The example with `dictionary/standard.yaml` unreadable: a file only `loadModel` knows. */
const brokenDictionary = (): Files =>
  withFile(exampleCopy(), 'dictionary/standard.yaml', 'words: 3\n');

describe('모델 고르기와 보기', () => {
  let open: Connected[] = [];
  const keep = <T extends Connected>(c: T): T => {
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });
  const errorOf = (result: { structuredContent: unknown }) =>
    (result.structuredContent as { error: unknown }).error;

  describe('고르기', () => {
    test('"." is the opened folder itself', async () => {
      const c = keep(await serve(exampleCopy()));
      const result = await c.call('list_entities', { model: '.' });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toMatchObject({ model: SHOP });
    });

    test('without "model" the one model is picked', async () => {
      const c = keep(await serve(exampleCopy()));
      const result = await c.call('get_entity', { entity: 'tag' });
      expect(result.structuredContent).toMatchObject({ model: SHOP });
    });

    test('a model one folder down is named by its folder, and so are its files', async () => {
      const c = keep(await serve(exampleCopy('shop/')));
      const result = await c.call('get_entity', {
        model: 'shop',
        entity: 'order',
      });
      expect(result.structuredContent).toMatchObject({
        model: { dir: 'shop', id: 'shop', name: '쇼핑몰' },
        file: 'shop/entities/order.yaml',
      });
    });

    test('"./a" is not "a": no other normalizing', async () => {
      const c = keep(await serve(twoCopies()));
      const result = await c.call('list_entities', { model: './a' });
      expect(errorOf(result)).toEqual({
        code: 'model-not-found',
        message: 'No model at "./a". Models: a, b',
        models: ['a', 'b'],
      });
    });

    test('"a/" is not "a" either', async () => {
      const c = keep(await serve(twoCopies()));
      const result = await c.call('list_entities', { model: 'a/' });
      expect(errorOf(result)).toEqual({
        code: 'model-not-found',
        message: 'No model at "a/". Models: a, b',
        models: ['a', 'b'],
      });
    });

    test('the opened folder as a model is listed as "."', async () => {
      const c = keep(await serve(exampleCopy()));
      const result = await c.call('list_entities', { model: 'c' });
      expect(errorOf(result)).toEqual({
        code: 'model-not-found',
        message: 'No model at "c". Models: .',
        models: ['.'],
      });
    });

    test('no-model comes before model-not-found', async () => {
      const c = keep(await serve(emptyFs()));
      const result = await c.call('get_entity', { model: 'c', entity: 'x' });
      expect(errorOf(result)).toEqual({
        code: 'no-model',
        message: 'No model found in the opened folder',
      });
    });

    test('eleven models: ten named and ", …"', async () => {
      let files: Files = {};
      for (let i = 0; i <= 10; i += 1) {
        files = { ...files, ...exampleCopy(`m${String(i).padStart(2, '0')}/`) };
      }
      const c = keep(await serve(files));
      const result = await c.call('list_entities', {});
      expect(errorOf(result)).toEqual({
        code: 'model-required',
        message:
          'Several models (11): m00, m01, m02, m03, m04, m05, m06, m07, m08, m09, …; pass "model"',
        models: [
          'm00',
          'm01',
          'm02',
          'm03',
          'm04',
          'm05',
          'm06',
          'm07',
          'm08',
          'm09',
        ],
      });
    });

    test('a model.yaml gone after the search: model.yaml is missing, no issues', async () => {
      const inner = memoryFs(exampleCopy());
      const fs: FileSystemAdapter = {
        ...inner,
        list: (dir) => inner.list(dir),
        readText: (path) =>
          path === 'model.yaml'
            ? Promise.reject(new FileNotFoundError(path))
            : inner.readText(path),
      };
      const c = keep(await serve(fs));
      const result = await c.call('list_entities', {});
      expect(result.isError).toBe(true);
      expect(errorOf(result)).toEqual({
        code: 'model-unreadable',
        message: 'Cannot read the model at .: model.yaml is missing',
      });
    });

    test("a broken model.yaml: model-unreadable with that file's issues", async () => {
      const c = keep(await serve(brokenManifestA()));
      const result = await c.call('list_entities', { model: 'a' });
      expect(errorOf(result)).toEqual({
        code: 'model-unreadable',
        message:
          "Cannot read the model at a: / must have required property 'formatVersion'",
        issues: [
          {
            rule: 'schema',
            severity: 'error',
            file: 'a/model.yaml',
            path: '',
            line: 1,
            column: 1,
            message: "/ must have required property 'formatVersion'",
          },
          {
            rule: 'schema',
            severity: 'error',
            file: 'a/model.yaml',
            path: '/name',
            line: 2,
            column: 1,
            message: '/name must be string',
          },
        ],
        issueTotal: 2,
      });
    });

    test('the broken model.yaml stops the call before the changeset is read', async () => {
      const c = keep(await serve(brokenManifestA()));
      const result = await c.call('get_entity', {
        model: 'a',
        entity: 'tag',
        changeset: 'nope',
      });
      expect(errorOf(result)).toEqual({
        code: 'model-unreadable',
        message:
          "Cannot read the model at a: / must have required property 'formatVersion'",
        issues: [
          {
            rule: 'schema',
            severity: 'error',
            file: 'a/model.yaml',
            path: '',
            message: "/ must have required property 'formatVersion'",
          },
          {
            rule: 'schema',
            severity: 'error',
            file: 'a/model.yaml',
            path: '/name',
            message: '/name must be string',
          },
        ],
        issueTotal: 2,
      });
    });

    test('model-unreadable carries only the issues of model.yaml, not of other files', async () => {
      const files = withFile(
        withFile(twoCopiesFiles(), 'a/entities/bad.yaml', 'id: bad\nname: 3\n'),
        'a/model.yaml',
        'id: shop\nname: 3\n',
      );
      const c = keep(await serve(over(files)));
      const error = errorOf(await c.call('list_entities', { model: 'a' })) as {
        issues: { file: string }[];
      };
      expect(error.issues.map((issue) => issue.file)).toEqual([
        'a/model.yaml',
        'a/model.yaml',
      ]);
    });

    test('the healthy copy next to it is read', async () => {
      const c = keep(await serve(brokenManifestA()));
      const result = await c.call('list_entities', { model: 'b' });
      expect(result.structuredContent).toMatchObject({
        model: { dir: 'b', id: 'shop', name: '쇼핑몰' },
        total: 10,
      });
    });

    test('a success starts with "model"; an error has only "error"', async () => {
      const c = keep(await serve(exampleCopy()));
      const ok = await c.call('get_entity', { entity: 'tag' });
      expect(Object.keys(ok.structuredContent as object)[0]).toBe('model');
      const bad = await c.call('get_entity', { entity: 'nope' });
      expect(Object.keys(bad.structuredContent as object)).toEqual(['error']);
    });
  });

  describe('보기', () => {
    test('get_entity with the changeset of D.6 sees delivery and its three attributes', async () => {
      const c = keep(await serve(withD6()));
      const result = await c.call('get_entity', {
        entity: 'delivery',
        changeset: D6_ID,
      });
      expect(result.isError).toBe(false);
      const entity = (
        result.structuredContent as {
          entity: { attributes: { id: string; migratedFrom?: unknown }[] };
        }
      ).entity;
      expect(entity.attributes.map((a) => a.id)).toEqual([
        'dlvr_no',
        'dlvr_dtm',
        'ord_no',
      ]);
      expect(entity.attributes[2]!.migratedFrom).toEqual([
        { relationship: 'order_delivery', attribute: 'ord_no' },
      ]);
    });

    test('without the changeset the files are seen as they are', async () => {
      const c = keep(await serve(withD6()));
      const result = await c.call('get_entity', { entity: 'delivery' });
      expect(errorOf(result)).toEqual({
        code: 'not-found',
        message: 'entity "delivery" does not exist',
      });
    });

    test('changeset-not-found names ten of eleven pending changesets and ", …"', async () => {
      let files = exampleCopy();
      const ids: string[] = [];
      for (let i = 10; i >= 0; i -= 1) {
        const id = `p${String(i).padStart(2, '0')}`;
        ids.unshift(id);
        files = withFile(
          files,
          changesetFile(id),
          handChangeset([
            { type: 'entity.update', id: 'tag', set: { name: id } },
          ]),
        );
      }
      const c = keep(await serve(files));
      const result = await c.call('list_entities', { changeset: 'nope' });
      expect(errorOf(result)).toEqual({
        code: 'changeset-not-found',
        message: `No changeset "nope" for model ".". Pending: ${ids.slice(0, 10).join(', ')}, …`,
        changesets: ids.slice(0, 10),
      });
    });

    test('no pending changeset: "Pending: none"', async () => {
      const c = keep(await serve(exampleCopy('shop/')));
      const result = await c.call('lookup_term', {
        name: '주문번호',
        changeset: 'nope',
      });
      expect(errorOf(result)).toEqual({
        code: 'changeset-not-found',
        message: 'No changeset "nope" for model "shop". Pending: none',
        changesets: [],
      });
    });

    test('a changeset for another model is changeset-invalid', async () => {
      const files = withFile(
        exampleCopy(),
        changesetFile('x'),
        '{ "version": 1, "model": "other", "createdAt": "now", "commands": [] }',
      );
      const c = keep(await serve(files));
      const result = await c.call('search_model', {
        query: '주문',
        changeset: 'x',
      });
      expect(errorOf(result)).toEqual({
        code: 'changeset-invalid',
        message: 'Changeset x is for model "other", not "shop"',
      });
    });

    test('a changeset of another version is changeset-invalid', async () => {
      const files = withFile(
        exampleCopy(),
        changesetFile('x'),
        '{ "version": 2 }',
      );
      const c = keep(await serve(files));
      const result = await c.call('get_subject_area', { changeset: 'x' });
      expect(errorOf(result)).toEqual({
        code: 'changeset-invalid',
        message: 'Changeset x has version 2; this server reads version 1',
      });
    });

    test('a stale changeset: the core refusal with changeset and stale: true', async () => {
      const files = withoutFile(withD6(), 'entities/order.yaml');
      const c = keep(await serve(over(files)));
      const result = await c.call('get_entity', {
        entity: 'tag',
        changeset: D6_ID,
      });
      expect(errorOf(result)).toEqual({
        code: 'not-found',
        message: 'commands[4]: entity "order" does not exist',
        index: 4,
        changeset: D6_ID,
        stale: true,
      });
      expect(result.texts).toEqual([
        [
          'not-found: commands[4]: entity "order" does not exist',
          `The pending changeset ${D6_ID} no longer applies to the files. Fix the files, or start over with newChangeset: true.`,
        ].join('\n'),
      ]);
    });

    test('an empty changeset is invalid-command, without stale or index', async () => {
      const files = withFile(
        exampleCopy(),
        changesetFile('empty'),
        handChangeset([]),
      );
      const fs = over(files);
      const c = keep(await serve(fs));
      const result = await c.call('get_entity', {
        entity: 'order',
        changeset: 'empty',
      });
      expect(errorOf(result)).toEqual({
        code: 'invalid-command',
        message: '/commands must NOT have fewer than 1 items',
        changeset: 'empty',
      });
      expect(fs.counts.writeText + fs.counts.remove).toBe(0);
    });

    test('a view with a changeset has no positions, and its issues no line or column', async () => {
      const fs = guardAdapter(memoryFs(withD6(unreadableEntityFiles())));
      const opened = await openModel(fs, await pickModel(fs, undefined));
      const view = await viewOf(fs, opened, D6_ID);
      expect(view.positions).toBeUndefined();
      expect(view.changeset).toBe(D6_ID);
      expect(view.issues.map((issue) => issue.file)).toEqual([
        'entities/bad.yaml',
        'entities/bad.yaml',
      ]);
      for (const issue of view.issues) {
        expect(issue).not.toHaveProperty('line');
        expect(issue).not.toHaveProperty('column');
      }
      expect(view.model.entities.map((e) => e.data.id)).toContain('delivery');
    });

    test('a view of the files: the read issues and validateModel with positions', async () => {
      const files = unreadableEntityFiles();
      const fs = guardAdapter(memoryFs(files));
      const opened = await openModel(fs, await pickModel(fs, undefined));
      const view = await viewOf(fs, opened, undefined);
      const loaded = await loadModel(memoryFs(files), '');
      expect(view.issues).toEqual([
        ...loaded.issues,
        ...validateModel(loaded.model, loaded.positions),
      ]);
      expect(view.issues[0]).toMatchObject({
        file: 'entities/bad.yaml',
        line: 1,
      });
      expect(view.positions).toBeDefined();
      expect(view.changeset).toBeUndefined();
    });

    test('openModel gives the head of model.yaml', async () => {
      const fs = guardAdapter(memoryFs(exampleCopy('shop/')));
      const opened = await openModel(fs, await pickModel(fs, 'shop'));
      expect(opened.picked).toEqual({ dir: 'shop', shown: 'shop' });
      expect(opened.id).toBe('shop');
      expect(opened.name).toBe('쇼핑몰');
    });
  });

  describe('보기의 문제와 예약 경로 (3단계 리뷰)', () => {
    test('the file view holds the errors of validateModel, with their places', async () => {
      const example = exampleCopy();
      const fs = memoryFs(
        withFile(
          example,
          'subject-areas/catalog.yaml',
          example['subject-areas/catalog.yaml']!.replace(
            '  - tag\n',
            '  - tag\n  - ghost\n',
          ),
        ),
      );
      const opened = await openModel(fs, await pickModel(fs, undefined));
      const view = await viewOf(fs, opened, undefined);
      expect(
        view.issues.map((issue) => [
          issue.rule,
          issue.file,
          issue.line !== undefined,
        ]),
      ).toEqual([['R02', 'subject-areas/catalog.yaml', true]]);
    });

    test('a changeset run on the view takes the reserved paths: entity bad cannot take the unreadable file', async () => {
      const c = keep(
        await serve(
          over(
            withFile(
              unreadableEntityFiles(),
              changesetFile('mk'),
              handChangeset([
                { type: 'entity.create', name: '나쁨', id: 'bad' },
              ]),
            ),
          ),
        ),
      );
      const result = await c.call('get_entity', {
        entity: 'bad',
        changeset: 'mk',
      });
      expect(result.structuredContent).toEqual({
        error: {
          code: 'id-taken',
          message:
            'commands[0]: entity id "bad" cannot be used: entities/bad.yaml is already in use',
          index: 0,
          changeset: 'mk',
          stale: true,
        },
      });
    });
  });

  describe('예약 경로', () => {
    test('reservedFiles are listReservedFiles and the files of the read errors', async () => {
      const files = brokenDictionary();
      const fs = guardAdapter(memoryFs(files));
      const opened = await openModel(fs, await pickModel(fs, undefined));
      const listed = await listReservedFiles(memoryFs(files), '');
      expect(listed).not.toContain('dictionary/standard.yaml');
      expect(opened.reservedFiles).toEqual(
        [...listed, 'dictionary/standard.yaml'].sort((a, b) =>
          a < b ? -1 : a > b ? 1 : 0,
        ),
      );
    });

    test('a file both lists name is there once', async () => {
      const files = unreadableEntityFiles();
      const fs = guardAdapter(memoryFs(files));
      const opened = await openModel(fs, await pickModel(fs, undefined));
      expect(opened.reservedFiles).toEqual(
        await listReservedFiles(memoryFs(files), ''),
      );
      expect(opened.reservedFiles).toContain('entities/bad.yaml');
    });
  });

  test('no call writes or removes a file', async () => {
    const fs = over(withD6());
    const c = keep(await serve(fs));
    await c.call('list_entities', { changeset: D6_ID });
    await c.call('get_entity', { entity: 'delivery', changeset: D6_ID });
    await c.call('search_model', { query: '배송', changeset: D6_ID });
    await c.call('get_subject_area', { changeset: D6_ID });
    await c.call('lookup_term', { name: '배송번호', changeset: D6_ID });
    await c.call('get_entity', { entity: 'nope' });
    expect(fs.counts.writeText).toBe(0);
    expect(fs.counts.remove).toBe(0);
  });
});
