import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  change,
  example,
  openApp,
  renderWith,
  tearDownApps,
} from '../testing/app';
import { under } from '../testing/model-text';
import { LeftPanel } from './LeftPanel';
import { TopBar } from './TopBar';

afterEach(tearDownApps);

const checked = (id: string) =>
  screen.getByTestId(id).getAttribute('aria-checked');

describe('상단 바', () => {
  test('one model: its name as text, no select; the folder name and "다른 폴더 열기"', async () => {
    const h = await openApp();
    renderWith(h, <TopBar />);
    expect(screen.getByTestId('model-name').textContent).toBe('쇼핑몰');
    expect(screen.queryByTestId('model-select')).toBeNull();
    expect(screen.getByTestId('folder-name').textContent).toBe('shop');
    expect(screen.getByTestId('open-other-folder').textContent).toBe(
      '다른 폴더 열기',
    );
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
    expect(h.store.getState().display.catalog).toEqual({
      names: 'physical',
      level: 'key',
    });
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
    change(() => h.store.setState({ switching: 'x' }));
    expect(status.textContent).toBe('읽는 중');
    change(() => h.store.setState({ switching: null, watch: 'polling' }));
    expect(status.textContent).toBe('주기적으로 확인 중');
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
