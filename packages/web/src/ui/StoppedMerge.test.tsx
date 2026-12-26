import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  serializeModel,
  type FileSystemAdapter,
} from '@erdmaker/core';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { UnreadMerge, type StoppedMerge } from '../fs/git';
import { example, openApp, renderWith, tearDownApps } from '../testing/app';
import { App } from './App';

vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

type Files = Record<string, string>;
const CUSTOMER = 'entities/customer.yaml';
const PRODUCT = 'entities/product.yaml';

const by = (id: string) => screen.getByTestId(id);
const has = (id: string) => screen.queryByTestId(id) !== null;
const click = (id: string) => fireEvent.click(by(id));
const locked = (id: string) => by(id).getAttribute('aria-disabled') === 'true';

/** `files` with `from` in `path` made `to`. */
const put = (files: Files, path: string, from: string, to: string): Files => {
  expect(files[path]).toContain(from);
  return { ...files, [path]: files[path]!.replace(from, to) };
};

const commit = (id: string) => ({ id: id.repeat(40), subject: `커밋 ${id}` });

interface Given {
  base: Files;
  ours: Files;
  theirs: Files;
  /** What Git left in the folder. */
  left: Files;
}

function stopped(
  { base, ours, theirs, left }: Given,
  more: Partial<StoppedMerge> = {},
): StoppedMerge {
  return {
    kind: 'merge',
    branch: 'main',
    ours: commit('a'),
    theirs: commit('b'),
    starts: [commit('c')],
    open: () =>
      Promise.resolve({
        versions: {
          base: createMemoryFileSystem(base),
          ours: createMemoryFileSystem(ours),
          theirs: createMemoryFileSystem(theirs),
        },
        left: {
          known: true,
          files: Object.keys(left),
          versions: [
            ...new Set([...Object.keys(ours), ...Object.keys(theirs)]),
          ],
          left: (path) => left[path],
        },
      }),
    ...more,
  };
}

/** Both changed the length of an e-mail; each changed something else too. */
function both(): Given {
  const base = example();
  const ours = put(base, CUSTOMER, 'length: 320', 'length: 100');
  const theirs = put(
    put(base, CUSTOMER, 'length: 320', 'length: 200'),
    PRODUCT,
    'name: 상품\n',
    'name: 판매 상품\n',
  );
  const left = put(
    { ...theirs },
    CUSTOMER,
    '          length: 200'.trimStart(),
    'length: 100\n<<<<<<< HEAD\n=======\n>>>>>>> side',
  );
  return { base, ours, theirs, left };
}

async function opened(
  given: Given,
  options: {
    now?: Files;
    more?: Partial<StoppedMerge>;
    writeAnswer?: 'denied';
  } = {},
) {
  let merge: StoppedMerge | null = stopped(given, options.more);
  const h = await openApp(options.now ?? given.left, {
    merge: () => merge,
    ...(options.writeAnswer && {
      writeAccess: 'prompt',
      writeAnswer: options.writeAnswer,
    }),
  });
  const fs = [...h.adapters.values()].at(-1) as FileSystemAdapter;
  renderWith(h, <App store={h.store} />);
  click('notice-merge-stopped-action');
  await waitFor(() =>
    expect(
      has('stopped-merge-count') ||
        has('stopped-merge-problem') ||
        has('stopped-merge-start-ccccccc'),
    ).toBe(true),
  );
  return {
    h,
    fs,
    end: () => {
      merge = null;
    },
  };
}

const TYPE = 'conflict-entity:customer/attribute:email/type';

describe('멈춘 병합 (merge-screen)', () => {
  test('one question, nothing written before it is answered; then the merged model, once told', async () => {
    const given = both();
    const { h, fs } = await opened(given);
    expect(by('notice-merge-stopped').textContent).toContain('병합 도중');
    expect(by('stopped-merge-count').textContent).toBe('정할 것 1 · 남은 것 1');
    const text = by(TYPE).textContent;
    expect(text).toContain('이메일(email) · 타입');
    expect(text).toContain('갈라지기 전: string(320)');
    expect(text).toContain('내 것string(100)');
    expect(text).toContain('상대 것string(200)');
    expect(locked('stopped-merge-write')).toBe(true);
    click('stopped-merge-write');
    expect(await fs.readText(CUSTOMER)).toBe(given.left[CUSTOMER]);

    click(`${TYPE}-theirs`);
    expect(by('stopped-merge-count').textContent).toBe('정할 것 1 · 남은 것 0');
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    expect(by('stopped-merge-plan').textContent).toBe(
      '파일 1개를 쓰고 0개를 지웁니다.',
    );
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-done'));
    expect(by('stopped-merge-done').textContent).toContain('git commit');
    // Theirs to the letter, comments and all.
    expect(await fs.readText(CUSTOMER)).toBe(given.theirs[CUSTOMER]);
    expect(await fs.readText(PRODUCT)).toBe(given.theirs[PRODUCT]);
    click('stopped-merge-close');
    await act(() => h.settle());
    expect(h.store.getState().issues.errors).toBe(0);
    // Git waits still, for the commit: the tab says so, no band asks again.
    expect(has('notice-merge-stopped')).toBe(false);
    click('left-tab-changes');
    expect(by('stopped-merge').textContent).toContain('멈춘 병합');
    // Edits are taken again.
    let result: { ok: boolean } | undefined;
    await act(async () => {
      result = await h.store
        .getState()
        .execute({ type: 'entity.update', id: 'tag', set: { name: '표' } });
    });
    expect(result?.ok).toBe(true);
  });

  test('the rest for one side, and an answer about a whole takes those of its parts', async () => {
    const base = example();
    const ours = put(
      put(base, CUSTOMER, 'length: 320', 'length: 100'),
      PRODUCT,
      'name: 상품\n',
      'name: 물건\n',
    );
    const theirs = put(
      put(base, CUSTOMER, 'length: 320', 'length: 200'),
      PRODUCT,
      'name: 상품\n',
      'name: 판매 상품\n',
    );
    const { fs } = await opened({ base, ours, theirs, left: ours });
    expect(by('stopped-merge-count').textContent).toBe('정할 것 2 · 남은 것 2');
    click(`${TYPE}-theirs`);
    click('stopped-merge-rest-ours');
    expect(by('stopped-merge-count').textContent).toBe('정할 것 2 · 남은 것 0');
    expect((by(`${TYPE}-theirs`) as HTMLInputElement).checked).toBe(true);
    expect(has('stopped-merge-rest-ours')).toBe(false);
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-done'));
    expect(await fs.readText(CUSTOMER)).toBe(theirs[CUSTOMER]);
    expect(await fs.readText(PRODUCT)).toBe(ours[PRODUCT]);
  });

  test('a file changed by hand is written over only when told to', async () => {
    const given = both();
    const mine = put(given.left, PRODUCT, '판매 상품', '내가 고친 상품');
    const { fs } = await opened(given, { now: mine });
    click(`${TYPE}-ours`);
    await waitFor(() => by('stopped-merge-edited'));
    expect(by('stopped-merge-edited').textContent).toContain(PRODUCT);
    expect(locked('stopped-merge-write')).toBe(true);
    click('stopped-merge-write');
    expect(await fs.readText(PRODUCT)).toBe(mine[PRODUCT]);
    click('stopped-merge-overwrite');
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-done'));
    expect(await fs.readText(PRODUCT)).toBe(given.theirs[PRODUCT]);
  });

  test('a file changed while the dialog is open: shown anew, not written', async () => {
    const given = both();
    const { fs } = await opened(given);
    click(`${TYPE}-ours`);
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    const mine = put(given.left, PRODUCT, '판매 상품', '방금 고친 상품');
    await fs.writeText(PRODUCT, mine[PRODUCT]!);
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-problem'));
    expect(by('stopped-merge-problem').textContent).toContain('바뀌었습니다');
    expect(by('stopped-merge-edited').textContent).toContain(PRODUCT);
    expect(await fs.readText(PRODUCT)).toBe(mine[PRODUCT]);
    expect(await fs.readText(CUSTOMER)).toBe(given.left[CUSTOMER]);
  });

  test('nothing is written without the permission, or once Git is done', async () => {
    const given = both();
    const denied = await opened(given, { writeAnswer: 'denied' });
    click(`${TYPE}-ours`);
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-problem'));
    expect(by('stopped-merge-problem').textContent).toContain('권한');
    expect(await denied.fs.readText(CUSTOMER)).toBe(given.left[CUSTOMER]);
    cleanup();
    tearDownApps();

    const { fs, end } = await opened(given);
    click(`${TYPE}-ours`);
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    end();
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-problem'));
    expect(by('stopped-merge-problem').textContent).toContain('끝났거나');
    expect(await fs.readText(CUSTOMER)).toBe(given.left[CUSTOMER]);
  });

  test('several versions to start from: chosen first', async () => {
    const given = both();
    const starts = [commit('c'), commit('d')];
    const open = vi.fn(stopped(given).open);
    await opened(given, { more: { starts, open } });
    expect(open).not.toHaveBeenCalled();
    click('stopped-merge-start-ddddddd');
    await waitFor(() => by('stopped-merge-count'));
    expect(open).toHaveBeenCalledWith(starts[1]!.id);
  });

  test('a rebase calls its sides what they are; an unreadable version is told', async () => {
    const given = both();
    await opened(given, { more: { kind: 'rebase', branch: null } });
    expect(by(TYPE).textContent).toContain('옮겨 갈 브랜치string(100)');
    expect(by(TYPE).textContent).toContain('내 커밋string(200)');
    cleanup();
    tearDownApps();
    await opened({ ...given, theirs: { ...given.theirs, [PRODUCT]: 'id: [' } });
    expect(by('stopped-merge-problem').textContent).toContain('읽지 못한 파일');
    expect(screen.getByText(/상대 것 ·/).textContent).toContain(PRODUCT);
  });

  test('an answer is seen as long as it does something', async () => {
    const base = example();
    const link = 'relationships/category_classifies_product.yaml';
    const drop = async (...commands: unknown[]) => {
      const fs = createMemoryFileSystem(base);
      const { model } = await loadModel(fs, '');
      const editor = createEditor(model);
      for (const command of commands) {
        expect(editor.execute(command)).toMatchObject({ ok: true });
      }
      const files: Files = {};
      for (const { file, text } of serializeModel(editor.model)) {
        files[file] = text;
      }
      return files;
    };
    const ours = await drop({ type: 'entity.delete', id: 'category' });
    const theirs = await drop({
      type: 'relationship.update',
      id: 'category_classifies_product',
      set: { name: 'other' },
    });
    expect(theirs[link]).toBeDefined();
    const { fs } = await opened({ base, ours, theirs, left: ours });
    const asked = 'conflict-relationship:category_classifies_product';
    click(`${asked}-theirs`);
    click('conflict-entity:category-theirs');
    // Still there to be seen, and to be changed.
    expect(
      (by('conflict-entity:category-theirs') as HTMLInputElement).checked,
    ).toBe(true);
    click(`${asked}-ours`);
    // It still brings the entity back, so it still says so.
    expect(
      (by('conflict-entity:category-theirs') as HTMLInputElement).checked,
    ).toBe(true);
    click('conflict-entity:category-ours');
    await waitFor(() => by('stopped-merge-plan'));
    // Now it does nothing, and is gone.
    expect(has('conflict-entity:category')).toBe(false);
    expect(by('stopped-merge-plan').textContent).toContain('이미 합친');
    expect(await fs.list('entities')).not.toContainEqual({
      name: 'category.yaml',
      kind: 'file',
    });
  });

  test('the rest goes to one side even where the answers hide each other', async () => {
    const base = example();
    const gone = async (id: string) => {
      const { model } = await loadModel(createMemoryFileSystem(base), '');
      const editor = createEditor(model);
      expect(editor.execute({ type: 'entity.delete', id })).toMatchObject({
        ok: true,
      });
      return Object.fromEntries(
        serializeModel(editor.model).map(({ file, text }) => [file, text]),
      );
    };
    const ours = await gone('corporate_customer');
    const theirs = await gone('personal_customer');
    const { fs } = await opened({ base, ours, theirs, left: ours });
    click('stopped-merge-rest-theirs');
    expect(by('stopped-merge-count').textContent).toContain('남은 것 0');
    await waitFor(() => expect(locked('stopped-merge-write')).toBe(false));
    click('stopped-merge-write');
    await waitFor(() => by('stopped-merge-done'));
    expect(await fs.list('entities')).toContainEqual({
      name: 'corporate_customer.yaml',
      kind: 'file',
    });
  });

  test('two long values that differ at the end are told apart', async () => {
    const long = '가'.repeat(120);
    const base = example();
    const [ours, theirs] = ['5년', '3년'].map((end) =>
      put(base, PRODUCT, 'name: 상품\n', `name: 상품\nnote: ${long} ${end}\n`),
    );
    await opened({ base, ours: ours!, theirs: theirs!, left: ours! });
    const text = by('conflict-entity:product/note').textContent;
    expect(text).toContain('5년');
    expect(text).toContain('3년');
  });

  test('one that cannot be read here is told of, and where to go', async () => {
    const h = await openApp(example(), {
      merge: () => {
        throw new UnreadMerge('merge', 'b'.repeat(40), new Error('no object'));
      },
    });
    renderWith(h, <App store={h.store} />);
    click('notice-merge-stopped-action');
    await waitFor(() => by('stopped-merge-problem'));
    expect(by('stopped-merge-problem').textContent).toContain('erdmaker merge');
  });

  test('a revert names the commit that goes', async () => {
    await opened(both(), { more: { kind: 'revert' } });
    const text = by('dialog-stopped-merge').textContent;
    expect(text).toContain('되돌릴 커밋bbbbbbb');
    expect(by(TYPE).textContent).toContain('되돌릴 커밋: string(320)');
    expect(by(TYPE).textContent).toContain('되돌린 뒤string(200)');
  });
});
