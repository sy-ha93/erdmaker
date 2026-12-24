import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { expect, test } from 'vitest';
import { example } from '../testing/example';
import { ALL_TAB } from '../state/tabs';
import { buildView } from '../view/view';
import { MODEL_ELEMENT, viewerModel, viewerPage } from './viewer-file';

const shop = async (): Promise<ReadonlyModel> =>
  (await loadModel(createMemoryFileSystem(example()), '')).model;

test("the viewer's model draws as the model itself, with either names", async () => {
  const model = await shop();
  const kept = JSON.parse(JSON.stringify(viewerModel(model))) as ReadonlyModel;
  for (const names of ['logical', 'physical'] as const) {
    for (const tab of [ALL_TAB, 'sales', 'party']) {
      const state = {
        tab,
        names,
        level: 'attribute',
        filter: undefined,
      } as const;
      expect(buildView(kept, state)).toEqual(buildView(model, state));
    }
  }
});

test('notes, extensions, words, terms and file names stay out', async () => {
  const model = structuredClone(await shop()) as {
    -readonly [K in keyof ReadonlyModel]: ReadonlyModel[K];
  };
  const [first, ...rest] = model.entities;
  model.entities = [
    {
      file: 'secret-file',
      data: {
        ...first.data,
        note: 'secret-note',
        ext: { x: 'secret-ext' },
        attributes: first.data.attributes.map((attribute) => ({
          ...attribute,
          note: 'secret-note',
          ext: { x: 'secret-ext' },
        })),
        keys: first.data.keys!.map((key) => ({
          ...key,
          ext: { x: 'secret-ext' },
        })),
      },
    },
    ...rest,
  ];
  model.manifest = {
    file: 'secret-file',
    data: { ...model.manifest!.data, dictionaries: ['../secret-folder'] },
  };
  const text = JSON.stringify(viewerModel(model));
  expect(text).not.toContain('secret');
  expect(text).not.toContain('"words"');
  expect(text).not.toContain('"terms"');
  expect(text).toContain('"domains"');
});

test('neither the model nor the program can end its script element', async () => {
  const model = await shop();
  const evil: ReadonlyModel = {
    ...model,
    manifest: {
      file: '',
      data: { ...model.manifest!.data, name: '</script><script>$& alert(1)' },
    },
  };
  const page = viewerPage(evil, 'const a = "</script><!--$&";');
  expect(page.match(/<\/script>/g)).toHaveLength(2);
  expect(page).not.toContain('<!--');
  expect(page).toContain('const a = "<\\/script>\\x3C!--$&";');
  const data = page.split(`id="${MODEL_ELEMENT}">`)[1]!.split('</script>')[0]!;
  expect(JSON.parse(data).manifest.data.name).toBe(
    '</script><script>$& alert(1)',
  );
});
