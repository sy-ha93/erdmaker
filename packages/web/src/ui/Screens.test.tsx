import { createMemoryFileSystem } from '@erdmaker/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createHandleFileSystem } from '../fs/handle-fs';
import { probeRoot } from '../fs/probe';
import { createFakeFolder } from '../fs/testing/fake-handle';
import { createAppStore } from '../state/store';
import {
  change,
  example,
  openApp,
  openedApps,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { fakeHandle, setUpController } from '../testing/controller';
import { createDeferredFileSystem } from '../testing/deferred-fs';
import { lines, replaceIn, tinyModel } from '../testing/model-text';
import { App } from './App';
import { ErrorBoundary } from './screens/ErrorBoundary';

// Component tests do not draw the canvas (plan 2장 5).
vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

/** Real time passing, for the 200 ms of "읽는 중" (the screen's own timer). */
const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

const has = (id: string) => screen.queryByTestId(id) !== null;

/** A model of one area `a` holding two entities in schema `s1`, and `schemas: [s1, s2]`. */
function twoSchemas(): Record<string, string> {
  const files = tinyModel('m', {
    entities: ['one', 'two'],
    manifest: lines('schemas:', '  - name: s1', '  - name: s2'),
  });
  for (const id of ['one', 'two']) {
    files[`entities/${id}.yaml`] = files[`entities/${id}.yaml`].replace(
      `name: ${id}\n`,
      lines(`name: ${id}`, 'physical:', '  schema: s1'),
    );
  }
  files['subject-areas/a.yaml'] = lines(
    'id: a',
    'name: A',
    'entities:',
    '  - one',
    '  - two',
  );
  files['subject-areas/b.yaml'] = lines('id: b', 'name: B', 'entities: []');
  return files;
}

describe('AC-24 상태 화면', () => {
  test('AC-24: start and unsupported each show their own screen', () => {
    const start = createAppStore({
      win: { isSecureContext: true },
      files: {
        isSupported: () => true,
        requestReadAccess: () => Promise.resolve('granted'),
      },
    });
    const { unmount } = render(<App store={start} />);
    expect(has('screen-start')).toBe(true);
    expect(has('app-shell')).toBe(false);
    unmount();
    const unsupported = createAppStore({
      win: { isSecureContext: false },
      files: {
        isSupported: () => false,
        requestReadAccess: () => Promise.resolve('granted'),
      },
    });
    render(<App store={unsupported} />);
    expect(has('screen-unsupported')).toBe(true);
    expect(has('screen-start')).toBe(false);
  });

  test('AC-24: a folder with no model.yaml is "no model", with "폴더 열기" and "예제 모델 열기"', async () => {
    const h = await openApp({ 'notes.txt': 'x' }, { name: 'empty' });
    renderWith(h, <App store={h.store} />);
    expect(h.store.getState().status).toBe('no-model');
    const shown = screen.getByTestId('screen-no-model');
    expect(shown.querySelector('p')?.textContent).toBe(
      'empty에 model.yaml이 있는 폴더가 없습니다',
    );
    const openFolder = vi.fn(() => Promise.resolve());
    const openExample = vi.fn(() => Promise.resolve());
    change(() => h.store.setState({ openFolder, openExample }));
    fireEvent.click(screen.getByTestId('open-folder'));
    fireEvent.click(screen.getByTestId('open-example'));
    expect(openFolder).toHaveBeenCalledTimes(1);
    expect(openExample).toHaveBeenCalledTimes(1);
    expect(has('tab-bar')).toBe(false);
  });

  test('AC-24: a broken model.yaml is "모델을 읽지 못했습니다" with its issues (no issue-* IDs there)', async () => {
    const h = await openApp(
      replaceIn(example(), 'model.yaml', 'id: shop\n', 'id: [shop\n'),
    );
    renderWith(h, <App store={h.store} />);
    expect(h.store.getState().status).toBe('model-error');
    const shown = screen.getByTestId('screen-model-error');
    expect(shown.querySelector('p')?.textContent).toBe(
      '모델을 읽지 못했습니다',
    );
    const rows = shown.querySelectorAll('li');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].textContent).toMatch(/^오류model\.yaml/);
    expect(shown.querySelector('[data-testid^="issue-"]')).toBeNull();
  });

  test('AC-24: opening a folder whose read takes over 200 ms shows "읽는 중" with its name, then the model', async () => {
    const h = setUpController();
    openedApps.push(h);
    const fs = createDeferredFileSystem(createMemoryFileSystem(example()));
    const root = fakeHandle('shop');
    h.adapters.set(root, fs);
    fs.hold('entities/');
    h.picks.push(root);
    renderWith(h, <App store={h.store} />);
    // Not awaited: the open waits on the held entity files.
    let opened: Promise<void> = Promise.resolve();
    act(() => {
      opened = h.store.getState().openFolder();
    });
    await wait(100);
    expect(h.store.getState().status).toBe('loading');
    expect(has('screen-loading')).toBe(false);
    await wait(150);
    expect(screen.getByTestId('screen-loading').textContent).toBe(
      'shop 읽는 중',
    );
    fs.release('entities/');
    await act(async () => {
      await opened;
      await h.settle();
    });
    expect(h.store.getState().status).toBe('ready');
    expect(has('screen-loading')).toBe(false);
  });

  test('AC-24: a read done within 200 ms never shows "읽는 중" (opening and switching, P-05)', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    const shown: boolean[] = [];
    const watch = new MutationObserver(() => shown.push(has('screen-loading')));
    watch.observe(document.body, { subtree: true, childList: true });
    change(() => h.store.setState({ status: 'loading' }));
    await wait(150);
    change(() => h.store.setState({ status: 'ready' }));
    change(() => h.store.setState({ switching: 'other' }));
    await wait(150);
    change(() => h.store.setState({ switching: null }));
    await wait(150);
    watch.disconnect();
    expect(shown.some(Boolean)).toBe(false);
  });

  test('AC-24: a model switch over 200 ms shows "읽는 중" over the canvas, which stays', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    change(() => h.store.setState({ switching: 'other' }));
    await wait(250);
    expect(screen.getByTestId('screen-loading').textContent).toBe(
      'shop 읽는 중',
    );
    expect(has('canvas-stub')).toBe(true);
    expect(has('tab-bar')).toBe(true);
    change(() => h.store.setState({ switching: null }));
    expect(has('screen-loading')).toBe(false);
  });

  test('AC-24 (가): a reload ending in a permission error shows the band over the last model', async () => {
    const folder = createFakeFolder(example(), 'shop');
    const h = setUpController({
      files: { fsFor: (root) => createHandleFileSystem(root), probeRoot },
    });
    openedApps.push(h);
    await h.openPicked(folder.root);
    renderWith(h, <App store={h.store} />);
    folder.failNext(
      'getFile',
      new DOMException('The request is not allowed.', 'NotAllowedError'),
    );
    h.watchOf(folder.root).signal();
    await act(() => h.settle());
    expect(screen.getByTestId('notice-folder-lost').textContent).toContain(
      '폴더에 접근할 수 없습니다',
    );
    expect(has('canvas-stub')).toBe(true);
    expect(has('tab-area-catalog')).toBe(true);
    expect(has('entity-row-order')).toBe(true);
    expect(has('screen-no-model')).toBe(false);
  });

  test('AC-24 (다): every model.yaml gone is the no-model screen without the band', async () => {
    const folder = createFakeFolder(example(), 'shop');
    const h = setUpController({
      files: { fsFor: (root) => createHandleFileSystem(root), probeRoot },
    });
    openedApps.push(h);
    await h.openPicked(folder.root);
    renderWith(h, <App store={h.store} />);
    folder.delete('model.yaml');
    h.watchOf(folder.root).signal();
    await act(() => h.settle());
    expect(has('screen-no-model')).toBe(true);
    expect(has('notice-folder-lost')).toBe(false);
    expect(has('canvas-stub')).toBe(false);
  });

  test('AC-24: an empty area says so; no "필터 풀기" when the filter is not the cause', async () => {
    const h = await openApp(twoSchemas());
    renderWith(h, <App store={h.store} />);
    expect(has('canvas-empty')).toBe(false);
    change(() => h.store.getState().openTab('b'));
    expect(screen.getByTestId('canvas-empty').textContent).toBe(
      '이 주제영역에 보일 엔터티가 없습니다',
    );
    expect(has('clear-filter')).toBe(false);
  });

  test('AC-24: an empty area under a filter has no "필터 풀기": clearing it would show nothing either', async () => {
    const h = await openApp(twoSchemas());
    renderWith(h, <App store={h.store} />);
    change(() => h.store.getState().openTab('b'));
    change(() => h.store.getState().setSchemaFilter('s2'));
    expect(h.store.getState().schemaFilter).toBe('s2');
    expect(has('canvas-empty')).toBe(true);
    expect(has('clear-filter')).toBe(false);
  });

  test('AC-24: a tab emptied by the filter offers "필터 풀기", which clears it', async () => {
    const h = await openApp(twoSchemas());
    renderWith(h, <App store={h.store} />);
    change(() => h.store.getState().openTab('a'));
    change(() => h.store.getState().setSchemaFilter('s2'));
    expect(has('canvas-empty')).toBe(true);
    fireEvent.click(screen.getByTestId('clear-filter'));
    expect(h.store.getState().schemaFilter).toBeUndefined();
    expect(has('canvas-empty')).toBe(false);
  });

  test('AC-24: an error while drawing shows its words cut at 500, and "다시 읽기" reads again', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let broken = true;
    function Child() {
      if (broken) throw new Error('x'.repeat(600));
      return <p data-testid="child">fine</p>;
    }
    const onReread = vi.fn();
    render(
      <ErrorBoundary onReread={onReread}>
        <Child />
      </ErrorBoundary>,
    );
    const shown = screen.getByTestId('screen-error');
    expect(shown.getAttribute('role')).toBe('alert');
    expect(shown.querySelector('p')?.textContent).toBe(
      `화면을 그리다 오류가 났습니다: ${'x'.repeat(500)}`,
    );
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }));
    expect(onReread).toHaveBeenCalledTimes(1);
    expect(has('screen-error')).toBe(false);
    expect(has('child')).toBe(true);
  });

  test('AC-24: the app’s boundary catches a broken screen; "다시 읽기" gives the folder one reload', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    const reloads = h.store.getState().reloads;
    // A model with no entity list breaks the left panel while drawing.
    change(() =>
      h.store.setState({
        loaded: { ...h.store.getState().loaded!, model: {} as never },
      }),
    );
    expect(has('screen-error')).toBe(true);
    expect(has('app-shell')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }));
    await act(() => h.settle());
    expect(h.store.getState().reloads).toBe(reloads + 1);
  });
});

describe('단계 5 디자인 (F10 FR-17, 부록 J)', () => {
  test('the state screens hold a card: the words as the screen title (the first p), then the buttons', async () => {
    const empty = await openApp({ 'notes.txt': 'x' }, { name: 'empty' });
    const { unmount } = renderWith(empty, <App store={empty.store} />);
    const noModel = screen.getByTestId('screen-no-model');
    const card = noModel.querySelector('.card');
    expect(card?.className).toBe('card state-card');
    expect(card?.querySelector('p')?.className).toBe('state-title');
    expect(
      [...noModel.querySelectorAll('button')].map((b) => b.className),
    ).toEqual(['button primary', 'button', 'button', 'button']);
    unmount();
    const broken = await openApp(
      replaceIn(example(), 'model.yaml', 'id: shop\n', 'id: [shop\n'),
    );
    renderWith(broken, <App store={broken.store} />);
    const error = screen.getByTestId('screen-model-error');
    expect(error.querySelector('.card')?.className).toBe('card state-card');
    expect(error.querySelector('p')?.className).toBe('state-title');
    expect(error.querySelector('.card .issue-list')).not.toBeNull();
  });

  test('단계 5 리뷰 2회차: the drawing error’s title alone is the screen title (28/36 · 700); its 500-character words are 14/20 · 400 body text that wraps', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    // The screen's own stylesheet, so the computed style is the rules'.
    let dir = process.cwd();
    while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) dir = dirname(dir);
    const style = document.createElement('style');
    style.textContent = readFileSync(
      join(dir, 'packages/web/src/styles.css'),
      'utf8',
    );
    document.head.append(style);
    try {
      function Child(): never {
        throw new Error('x'.repeat(600));
      }
      render(
        <ErrorBoundary onReread={() => undefined}>
          <Child />
        </ErrorBoundary>,
      );
      const shown = screen.getByTestId('screen-error');
      const title = shown.querySelector<HTMLElement>('.state-title')!;
      const words = shown.querySelector<HTMLElement>('.state-error-text');
      const look = (element: HTMLElement) => {
        const computed = getComputedStyle(element);
        return [
          computed.fontSize,
          computed.lineHeight,
          computed.fontWeight,
          computed.overflowWrap,
        ];
      };
      expect(title.textContent).toBe('화면을 그리다 오류가 났습니다:');
      expect(look(title).slice(0, 3)).toEqual(['28px', '36px', '700']);
      expect(words?.textContent).toBe('x'.repeat(500));
      expect(look(words!)).toEqual(['14px', '20px', '400', 'anywhere']);
      // The words are not inside the title.
      expect(title.contains(words)).toBe(false);
    } finally {
      style.remove();
    }
  });

  test('the empty tab is a card too', async () => {
    const h = await openApp(twoSchemas());
    renderWith(h, <App store={h.store} />);
    change(() => h.store.getState().openTab('b'));
    const empty = screen.getByTestId('canvas-empty');
    expect(empty.querySelector('.card')?.className).toBe('card state-card');
    expect(empty.querySelector('p')?.className).toBe('state-title');
  });
});
