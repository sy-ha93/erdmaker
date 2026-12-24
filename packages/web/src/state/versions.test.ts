import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import { expect, test } from 'vitest';
import { fakeHandle, setUpController } from '../testing/controller';
import { createDeferredFileSystem } from '../testing/deferred-fs';
import { tinyModel, under } from '../testing/example';

test('a comparison dropped for a switch that is then dropped: another can be asked (F14)', async () => {
  const files = {
    ...under('a', tinyModel('a')),
    ...under('b', tinyModel('b')),
  };
  let give: (fs: FileSystemAdapter) => void = () => undefined;
  const h = setUpController({
    files: {
      gitVersion: () =>
        new Promise((resolve) => {
          give = resolve;
        }),
    },
  });
  const root = fakeHandle('project');
  const fs = createDeferredFileSystem(createMemoryFileSystem(files));
  h.adapters.set(root, fs);
  await h.openPicked(root);
  const state = () => h.store.getState();

  const asked = state().compareWith('refs/heads/main', 'main');
  expect(state().comparing).toBe(true);
  fs.hold('b/');
  void state().selectModel('b');
  await h.clock.flush();
  expect(state().switching).toBe('b');
  h.goTo('#/m/a');
  expect(state()).toMatchObject({ switching: null, model: 'a' });
  give(createMemoryFileSystem(files));
  await asked;
  expect(state()).toMatchObject({ comparing: false, compare: null });

  // None is begun while a switch is under way: it would come up on the other model.
  void state().selectModel('b');
  await h.clock.flush();
  await state().compareWith('refs/heads/main', 'main');
  expect(state().comparing).toBe(false);
  h.goTo('#/m/a');

  const again = state().compareWith('refs/heads/main', 'main');
  give(createMemoryFileSystem(files));
  await again;
  expect(state().compare).toMatchObject({ kind: 'version', name: 'main' });
  fs.release('b/');
  await h.settle();
  h.tearDown();
});
