import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  change,
  example,
  openApp,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { under } from '../testing/model-text';
import type { Harness } from '../testing/controller';
import { LeftPanel } from './LeftPanel';
import { RightPanel } from './right/RightPanel';
import { TopBar } from './TopBar';
import { DEFAULT_WINDOW_WIDTH, setWindowWidth } from '../testing/viewport';

afterEach(tearDownApps);
afterEach(() => setWindowWidth(DEFAULT_WINDOW_WIDTH));

const checked = (id: string) =>
  screen.getByTestId(id).getAttribute('aria-checked');

describe('상단 바', () => {
  test('one model: its name as text, no select; the folder name and "다른 폴더 열기"', async () => {
    // A wide window: the folder's name shown, the button with its text.
    setWindowWidth(1440);
    const h = await openApp();
    renderWith(h, <TopBar />);
    expect(screen.getByTestId('model-name').textContent).toBe('쇼핑몰');
    expect(screen.queryByTestId('model-select')).toBeNull();
    expect(screen.getByTestId('folder-name').textContent).toBe('shop');
    expect(screen.getByTestId('open-other-folder').textContent).toBe(
      '다른 폴더 열기',
    );
  });

  test('단계 4 리뷰 3회차: under 1280px "다른 폴더 열기" is a 32px icon button named by its label; under 1200px the folder name is hidden and goes into that name', async () => {
    setWindowWidth(1440);
    const h = await openApp();
    renderWith(h, <TopBar />);
    const button = screen.getByTestId('open-other-folder');
    const folder = screen.getByTestId('folder-name');
    expect(button.querySelector('svg')).toBeNull();
    expect(folder.hidden).toBe(false);
    setWindowWidth(1279);
    expect(button.textContent).toBe('');
    expect(button.classList.contains('top-icon')).toBe(true);
    const icon = button.querySelector('svg')!;
    expect([
      icon.getAttribute('width'),
      icon.getAttribute('stroke-width'),
      icon.getAttribute('aria-hidden'),
    ]).toEqual(['16', '2', 'true']);
    expect(button.getAttribute('aria-label')).toBe('다른 폴더 열기');
    expect(button.getAttribute('title')).toBe('다른 폴더 열기');
    expect(folder.hidden).toBe(false);
    setWindowWidth(1199);
    expect(folder.hidden).toBe(true);
    expect(button.getAttribute('aria-label')).toBe('다른 폴더 열기 (shop)');
    expect(button.getAttribute('title')).toBe('다른 폴더 열기 (shop)');
    expect(screen.getByRole('button', { name: /다른 폴더 열기/ })).toBe(button);
    setWindowWidth(1440);
    expect(folder.hidden).toBe(false);
    expect(button.textContent).toBe('다른 폴더 열기');
    expect(button.getAttribute('aria-label')).toBeNull();
  });

  test('an unread model at the opened folder itself is labelled "."', async () => {
    const h = await openApp(
      { ...under('a', example()), ...under('b', example()) },
      { name: 'project' },
    );
    renderWith(h, <TopBar />);
    change(() => h.store.setState({ models: [{ dir: '' }, { dir: 'b' }] }));
    const select = screen.getByTestId('model-select') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['.', 'b']);
  });

  test('two models: a select of their labels; choosing one switches', async () => {
    const h = await openApp(
      { ...under('a', example()), ...under('b', example()) },
      { name: 'project' },
    );
    renderWith(h, <TopBar />);
    const select = screen.getByTestId('model-select') as HTMLSelectElement;
    expect(screen.queryByTestId('model-name')).toBeNull();
    // b is not read yet: its folder is its label (decision 12).
    expect([...select.options].map((o) => o.textContent)).toEqual([
      '쇼핑몰',
      'b',
    ]);
    expect(select.value).toBe('a');
    const selectModel = vi.fn(() => Promise.resolve());
    change(() => h.store.setState({ selectModel }));
    fireEvent.change(select, { target: { value: 'b' } });
    expect(selectModel).toHaveBeenCalledWith('b');
  });

  test('the names and the level are radio groups showing the open tab’s values (P-06)', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
    expect(checked('names-logical')).toBe('true');
    expect(checked('names-physical')).toBe('false');
    expect(checked('level-attribute')).toBe('true');
    expect(screen.getByTestId('names-logical').getAttribute('role')).toBe(
      'radio',
    );
    expect(
      screen.getByTestId('names-logical').hasAttribute('aria-pressed'),
    ).toBe(false);
    fireEvent.click(screen.getByTestId('names-physical'));
    fireEvent.click(screen.getByTestId('level-key'));
    // Writable: saved into catalog's layout, not kept as this window's (F10 FR-12).
    await h.settle();
    expect(h.store.getState().display).toEqual({});
    expect(
      h.store
        .getState()
        .loaded?.model.layouts.find(
          (layout) => layout.data.subjectArea === 'catalog',
        )?.data.display,
    ).toEqual({ names: 'physical', level: 'key' });
    expect(h.store.getState().edit.save).toBe('saved');
    expect(checked('names-physical')).toBe('true');
    expect(checked('level-key')).toBe('true');
  });

  test('another tab shows its own values (decision 17)', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    fireEvent.click(screen.getByTestId('names-physical'));
    change(() => h.store.getState().openTab('sales'));
    expect(checked('names-logical')).toBe('true');
    change(() => h.store.getState().openTab('catalog'));
    expect(checked('names-physical')).toBe('true');
  });

  test('단계 5: the names and the level are the Design System segment; the radios keep their role', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    for (const group of screen.getAllByRole('radiogroup')) {
      expect(group.classList.contains('segment'), group.ariaLabel ?? '').toBe(
        true,
      );
      for (const radio of group.querySelectorAll('button')) {
        expect(radio.getAttribute('role')).toBe('radio');
        expect(radio.classList.contains('radio')).toBe(true);
      }
    }
  });

  test('단계 5: the problem count is a badge: success with none, warning with warnings only, danger with errors', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    const button = screen.getByTestId('issues-button');
    const badge = () => button.querySelector('.badge')!;
    expect(badge().getAttribute('data-tone')).toBe('success');
    expect(
      badge().querySelector('.badge-dot')!.getAttribute('aria-hidden'),
    ).toBe('true');
    change(() => h.store.setState({ issues: { errors: 0, warnings: 3 } }));
    expect(badge().getAttribute('data-tone')).toBe('warning');
    change(() => h.store.setState({ issues: { errors: 1, warnings: 3 } }));
    expect(badge().getAttribute('data-tone')).toBe('danger');
    expect(button.textContent).toBe('오류 1 · 경고 3');
  });

  test('단계 5: under 1280px "검색" and "화면 맞춤" are 32px icon buttons named by their labels; text buttons from 1280px', async () => {
    setWindowWidth(1440);
    const h = await openApp();
    renderWith(h, <TopBar />);
    const search = screen.getByTestId('focus-search');
    const fit = screen.getByTestId('fit-view');
    expect([search.textContent, fit.textContent]).toEqual([
      '검색',
      '화면 맞춤',
    ]);
    expect(search.getAttribute('aria-label')).toBeNull();
    expect(search.getAttribute('title')).toBe('검색 (Ctrl+K, /)');
    setWindowWidth(1279);
    for (const [button, label, title] of [
      [search, '검색', '검색 (Ctrl+K, /)'],
      [fit, '화면 맞춤', '화면 맞춤'],
    ] as const) {
      expect(button.textContent).toBe('');
      expect(button.classList.contains('top-icon')).toBe(true);
      expect(button.querySelector('svg')!.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(button.getAttribute('aria-label')).toBe(label);
      expect(button.getAttribute('title')).toBe(title);
    }
    expect(screen.getByRole('button', { name: '화면 맞춤' })).toBe(fit);
  });

  test('the issues button: "문제 없음", errors and warnings; it turns the right panel to issues', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    const button = screen.getByTestId('issues-button');
    expect(button.textContent).toBe('문제 없음');
    change(() => h.store.setState({ issues: { errors: 2, warnings: 0 } }));
    expect(button.textContent).toBe('오류 2 · 경고 0');
    change(() => h.store.setState({ issues: { errors: 0, warnings: 3 } }));
    expect(button.textContent).toBe('오류 0 · 경고 3');
    fireEvent.click(button);
    expect(h.store.getState().rightTab).toBe('issues');
  });

  test('Ctrl+K, / and the search button put the focus in the search box', async () => {
    const h = await openApp();
    renderWith(
      h,
      <>
        <TopBar />
        <LeftPanel />
      </>,
    );
    const input = screen.getByTestId('search-input');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(document.activeElement).toBe(input);
    input.blur();
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(input);
    input.blur();
    fireEvent.click(screen.getByTestId('focus-search'));
    expect(document.activeElement).toBe(input);
  });

  test('/ typed in the search box is text, not a shortcut', async () => {
    const h = await openApp();
    renderWith(
      h,
      <>
        <TopBar />
        <LeftPanel />
      </>,
    );
    const input = screen.getByTestId('search-input');
    input.focus();
    const event = new KeyboardEvent('keydown', {
      key: '/',
      bubbles: true,
      cancelable: true,
    });
    input.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  test('the sync status: same as the folder, reading, checking now and then', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    const status = screen.getByTestId('sync-status');
    expect(status.textContent).toBe('폴더와 같음');
    expect(status.dataset.state).toBe('same');
    change(() => h.store.setState({ switching: 'x' }));
    expect(status.textContent).toBe('읽는 중');
    expect(status.dataset.state).toBe('reading');
    change(() => h.store.setState({ switching: null, watch: 'polling' }));
    expect(status.textContent).toBe('주기적으로 확인 중');
    expect(status.dataset.state).toBe('polling');
  });

  test('the sync status after the folder is lost: no access (P-33)', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    change(() =>
      h.store.setState({
        watch: 'off',
        folderLost: true,
        notices: [{ kind: 'folder-lost' }],
      }),
    );
    expect(screen.getByTestId('sync-status').textContent).toBe(
      '폴더에 접근할 수 없음',
    );
    expect(screen.getByTestId('sync-status').dataset.state).toBe('lost');
    // Closing the band does not bring the folder back.
    change(() => h.store.setState({ notices: [] }));
    expect(screen.getByTestId('sync-status').textContent).toBe(
      '폴더에 접근할 수 없음',
    );
  });

  test('fit-view and the other buttons are there', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    for (const id of [
      'focus-search',
      'fit-view',
      'names-logical',
      'names-physical',
      'level-entity',
      'level-key',
      'level-attribute',
    ]) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
  });
});

describe('상단 바의 실행 취소·다시 실행과 저장 표시 (F10 FR-08·16, 부록 E.1, AC-12·15·22·23)', () => {
  const button = (id: 'undo' | 'redo') =>
    screen.getByTestId(id) as HTMLButtonElement;

  /** Runs a command or a click within act, letting the edit and the write settle. */
  async function settled(h: Harness, work: () => unknown) {
    await act(async () => {
      await work();
    });
    await act(() => h.settle());
  }

  const orderName = (h: Harness) =>
    h.store
      .getState()
      .loaded!.model.entities.find((item) => item.data.id === 'order')!.data
      .name;

  test('appendix E.1 order: after fit-view and the DDL come undo and redo, icons named 실행 취소 and 다시 실행', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    const ids = [
      ...screen.getByTestId('top-bar').querySelectorAll('[data-testid]'),
    ].map((element) => element.getAttribute('data-testid'));
    const at = (id: string) => ids.indexOf(id);
    expect(at('open-ddl')).toBe(at('fit-view') + 1);
    expect(at('undo')).toBe(at('open-ddl') + 1);
    expect(at('redo')).toBe(at('undo') + 1);
    expect(at('sync-status')).toBeGreaterThan(at('redo'));
    expect(button('undo').getAttribute('aria-label')).toBe('실행 취소');
    expect(button('redo').getAttribute('aria-label')).toBe('다시 실행');
    for (const id of ['undo', 'redo'] as const) {
      expect(button(id).querySelector('svg'), id).not.toBeNull();
      expect(button(id).textContent, id).toBe('');
    }
  });

  test('off with nothing to undo or redo; on after an edit; each runs the edit session', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    expect(button('undo').disabled).toBe(true);
    expect(button('redo').disabled).toBe(true);
    await settled(h, () =>
      h.store.getState().execute({
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      }),
    );
    expect(button('undo').disabled).toBe(false);
    expect(button('redo').disabled).toBe(true);
    await settled(h, () => fireEvent.click(button('undo')));
    expect(orderName(h)).toBe('주문');
    expect(button('undo').disabled).toBe(true);
    expect(button('redo').disabled).toBe(false);
    await settled(h, () => fireEvent.click(button('redo')));
    expect(orderName(h)).toBe('주문서');
    expect(
      h.controller
        .commands()
        .map((entry) => entry.kind)
        .filter((kind) => kind !== 'reset'),
    ).toEqual(['execute', 'undo', 'redo']);
  });

  test('off while the model cannot be edited (decision 25), history or not', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    await settled(h, () =>
      h.store.getState().execute({
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      }),
    );
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(button('undo').disabled).toBe(true);
    change(() => h.store.setState({ dialog: null, folderLost: true }));
    expect(button('undo').disabled).toBe(true);
  });

  test('a press keeps the focus where it is (mousedown’s default is stopped)', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    await settled(h, () =>
      h.store.getState().execute({
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      }),
    );
    const pressed = (id: 'undo' | 'redo') => {
      const press = createEvent.mouseDown(button(id));
      fireEvent(button(id), press);
      return press.defaultPrevented;
    };
    expect(pressed('undo')).toBe(true);
    await settled(h, () => fireEvent.click(button('undo')));
    expect(pressed('redo')).toBe(true);
  });

  test('FR-08: with a cell being edited the button only drops its text, as Escape; the model is not undone', async () => {
    const h = await openApp();
    renderWith(
      h,
      <>
        <TopBar />
        <RightPanel />
      </>,
    );
    change(() => h.store.getState().revealEntity('order'));
    await settled(h, () =>
      h.store.getState().execute({
        type: 'entity.update',
        id: 'order',
        set: { definition: '주문 한 건' },
      }),
    );
    const field = screen.getByTestId('entity-field-name') as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: '주문서' } });
    expect(field.dataset.editing).toBe('true');
    const press = createEvent.mouseDown(button('undo'));
    fireEvent(button('undo'), press);
    expect(press.defaultPrevented).toBe(true);
    await settled(h, () => fireEvent.click(button('undo')));
    const after = screen.getByTestId('entity-field-name') as HTMLInputElement;
    expect(after.value).toBe('주문');
    expect(after.dataset.editing).toBeUndefined();
    const order = h.store
      .getState()
      .loaded!.model.entities.find((item) => item.data.id === 'order')!.data;
    expect(order.definition).toBe('주문 한 건');
    expect(
      h.controller.commands().filter((entry) => entry.kind === 'undo'),
    ).toHaveLength(0);
    // With nothing left being edited, the next press undoes.
    await settled(h, () => fireEvent.click(button('undo')));
    expect(
      h.store
        .getState()
        .loaded!.model.entities.find((item) => item.data.id === 'order')!.data
        .definition,
    ).not.toBe('주문 한 건');
  });

  test.each([
    ['saving', { save: 'saving' }, {}, '저장 중', 'warning'],
    ['saved', { save: 'saved' }, {}, '파일에 저장됨', 'success'],
    [
      'saved',
      { save: 'saved' },
      { watch: 'polling' },
      '파일에 저장됨 · 주기적으로 확인 중',
      'success',
    ],
    [
      'failed',
      { save: 'failed', pending: true },
      {},
      '저장하지 못함',
      'destructive',
    ],
    [
      'conflict',
      { save: 'conflict', pending: true },
      { dialog: { kind: 'conflict', paths: ['entities/order.yaml'] } },
      '밖에서 바뀐 파일과 겹침',
      'destructive',
    ],
    ['same', {}, {}, '폴더와 같음', 'success'],
    [
      'lost',
      { save: 'failed' },
      { folderLost: true },
      '폴더에 접근할 수 없음',
      'destructive',
    ],
    ['reading', { save: 'saved' }, { switching: 'x' }, '읽는 중', 'warning'],
  ] as const)(
    'appendix E.1: data-state %s, %o %o → "%s" with a %s dot',
    async (state, edit, rest, text, dot) => {
      const h = await openApp();
      renderWith(h, <TopBar />);
      change(() =>
        h.store.setState({
          edit: { ...h.store.getState().edit, ...edit },
          ...(rest as object),
        }),
      );
      const status = screen.getByTestId('sync-status');
      expect(status.dataset.state).toBe(state);
      expect(status.textContent).toBe(text);
      expect(status.querySelector('.sync-dot')?.getAttribute('data-tone')).toBe(
        dot,
      );
    },
  );

  test('단계 4 리뷰 2회차: saved while polling is two whole lines; one state is one line; no tooltip stands in for the text', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    const status = screen.getByTestId('sync-status');
    const lines = () =>
      [...status.querySelectorAll('.sync-line')].map(
        (line) => line.textContent,
      );
    expect(lines()).toEqual(['폴더와 같음']);
    change(() =>
      h.store.setState({
        edit: { ...h.store.getState().edit, save: 'saved' },
        watch: 'polling',
      }),
    );
    expect(lines()).toEqual(['파일에 저장됨', '주기적으로 확인 중']);
    // Read out as the one text of appendix E.1.
    expect(status.textContent).toBe('파일에 저장됨 · 주기적으로 확인 중');
    expect(status.hasAttribute('title')).toBe(false);
    expect(status.querySelector('.sync-dot')).not.toBeNull();
  });

  test('appendix E.1: a write saves, and the status says so', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    await settled(h, () =>
      h.store.getState().execute({
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      }),
    );
    expect(screen.getByTestId('sync-status').dataset.state).toBe('saved');
  });
});
