import { afterEach, expect, test } from 'vitest';
import { openApp, tearDownApps } from '../testing/app';
import { example } from '../testing/example';
import { messageText } from './prompt';

afterEach(tearDownApps);

const context = async (files: Record<string, string>) => {
  const h = await openApp(files);
  const text = messageText('hi', h.store.getState(), {
    pending: false,
    events: [],
  });
  return JSON.parse(/<context>(.*)<\/context>/.exec(text)![1]!) as object;
};

test('the files that could not be read are named to the model', async () => {
  expect(await context(example())).not.toHaveProperty('unreadableFiles');
  const files = example();
  files['entities/tag.yaml'] = 'id: [';
  expect(await context(files)).toMatchObject({
    unreadableFiles: ['entities/tag.yaml'],
    unreadableFileCount: 1,
  });
});

test('a file with an error the model still holds is not called unread', async () => {
  const files = example();
  files['model.yaml'] += 'dictionaries: [../../../outside]\n';
  const read = await context(files);
  expect(JSON.stringify(read)).not.toContain('"unreadableFiles":["model.yaml"');
});
