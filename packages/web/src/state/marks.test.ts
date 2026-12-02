import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  addFolder,
  setUpController,
  type Harness,
} from '../testing/controller';
import { example, tinyModel, under } from '../testing/example';
import { dropModelLoaded, markCanvasReady } from './marks';

let harness: Harness | undefined;
let marked: string[] = [];

beforeEach(() => {
  marked = [];
  vi.spyOn(performance, 'mark').mockImplementation((name: string) => {
    marked.push(name);
    return undefined as unknown as PerformanceMark;
  });
});

afterEach(() => {
  harness?.tearDown();
  harness = undefined;
  dropModelLoaded();
  vi.restoreAllMocks();
});

const setUp = () => {
  harness = setUpController();
  return harness;
};

async function change(h: Harness, root: FileSystemDirectoryHandle) {
  h.watchOf(root).signal();
  await h.settle();
}

/** The marks since the last call, the canvas having drawn once. */
function drawn(): string[] {
  markCanvasReady();
  const seen = marked;
  marked = [];
  return seen;
}

describe('P-45 첫 화면 표시', () => {
  test('opening a model marks it loaded, and the first canvas after it ready, once', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    expect(drawn()).toEqual(['erd:model-loaded', 'erd:canvas-ready']);
    expect(drawn()).toEqual([]);
  });

  test('a switch to another model marks the pair again', async () => {
    const h = setUp();
    const { root } = addFolder(h, 'p', {
      ...under('a', tinyModel('a')),
      ...under('b', tinyModel('b')),
    });
    await h.openPicked(root);
    drawn();
    await h.store.getState().selectModel('b');
    await h.settle();
    expect(drawn()).toEqual(['erd:model-loaded', 'erd:canvas-ready']);
  });

  test('a reload that changed the model marks the pair; one that read the same marks nothing', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    drawn();
    const text = await fs.readText('entities/tag.yaml');
    await fs.writeText('entities/tag.yaml', text);
    await change(h, root);
    expect(drawn()).toEqual([]);
    await fs.writeText(
      'entities/tag.yaml',
      text.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    await change(h, root);
    expect(h.store.getState().revision).toBe(1);
    expect(drawn()).toEqual(['erd:model-loaded', 'erd:canvas-ready']);
  });

  test('a model that becomes unreadable drops the waiting mark: a later canvas is not paired with it', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    marked = [];
    await fs.writeText('model.yaml', 'id: [shop\n');
    await change(h, root);
    expect(h.store.getState().status).toBe('model-error');
    expect(drawn()).toEqual([]);
  });

  test('P-47: a reload that ends in no model drops the waiting mark: a later canvas is not paired with it', async () => {
    const h = setUp();
    const { root, fs } = addFolder(h, 'shop', example());
    await h.openPicked(root);
    marked = [];
    await fs.remove('model.yaml');
    await change(h, root);
    expect(h.store.getState().status).toBe('no-model');
    expect(drawn()).toEqual([]);
  });

  test('a model unreadable at the first open marks nothing; fixed, it is marked when shown', async () => {
    const h = setUp();
    const files = example();
    const good = files['model.yaml'];
    const { root, fs } = addFolder(h, 'shop', {
      ...files,
      'model.yaml': 'id: [shop\n',
    });
    await h.openPicked(root);
    expect(h.store.getState().status).toBe('model-error');
    expect(drawn()).toEqual([]);
    await fs.writeText('model.yaml', good);
    await change(h, root);
    expect(h.store.getState().status).toBe('ready');
    expect(drawn()).toEqual(['erd:model-loaded', 'erd:canvas-ready']);
  });
});
