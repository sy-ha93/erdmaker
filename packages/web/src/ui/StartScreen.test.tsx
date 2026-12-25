import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { createFakeFolder, type FakeFolder } from '../fs/testing/fake-handle';
import {
  createAppStore,
  type AppStore,
  type RememberedPicked,
} from '../state/store';
import { App } from './App';

/** A window the folder can be opened in (decision 11). */
const supported = () => ({
  isSecureContext: true,
  showDirectoryPicker: () => Promise.reject(new Error('not in this test')),
});

/** A new store with the real file layer (`src/fs/open.ts`) for each test (plan 2장 16). */
function setUp(
  options: {
    win?: { isSecureContext: boolean };
    remembered?: (folder: FakeFolder) => Omit<RememberedPicked, 'handle'>;
  } = {},
) {
  const folder = createFakeFolder({ 'model.yaml': 'id: shop\n' }, 'shop');
  folder.permission = 'prompt';
  const granted = vi.fn<(handle: FileSystemDirectoryHandle) => void>();
  const store: AppStore = createAppStore({
    win: options.win ?? supported(),
    onFolderGranted: granted,
  });
  if (options.remembered) {
    store.setState({
      remembered: { ...options.remembered(folder), handle: folder.root },
    });
  }
  render(<App store={store} />);
  return { folder, granted, store };
}

const rememberedPrompt = () => ({ name: 'shop', access: 'prompt' as const });

describe('AC-16·AC-09 시작 화면', () => {
  test('AC-16: shows the product name, the three buttons and the drop hint', () => {
    setUp();
    expect(screen.getByTestId('screen-start')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'erdmaker',
    );
    expect(screen.getByTestId('open-folder').textContent).toBe('폴더 열기');
    expect(screen.getByTestId('open-example').textContent).toBe(
      '예제 모델 열기',
    );
    expect(screen.getByText('폴더를 이 창에 끌어놓아도 됩니다')).toBeTruthy();
    expect(screen.getByTestId('open-ddl').textContent).toBe(
      'DDL·DBML에서 만들기',
    );
    expect(screen.getAllByRole('button')).toHaveLength(4);
  });

  test('AC-09: no reopen button without a remembered folder', () => {
    setUp();
    expect(screen.queryByTestId('reopen-folder')).toBeNull();
  });

  test('AC-09: a remembered picked folder awaiting permission offers to reopen it by name', () => {
    setUp({ remembered: rememberedPrompt });
    expect(screen.getByTestId('reopen-folder').textContent).toBe(
      'shop 다시 열기',
    );
    expect(screen.getByTestId('open-folder')).toBeTruthy();
    expect(screen.getByTestId('open-example')).toBeTruthy();
  });

  test('AC-09: clicking reopen asks for read permission once, within the click', () => {
    const { folder } = setUp({ remembered: rememberedPrompt });
    fireEvent.click(screen.getByTestId('reopen-folder'));
    // Checked as soon as the click returns, before any promise settles.
    expect(folder.calls).toEqual(['requestPermission']);
  });

  test('AC-09: when granted, the folder is opened with its handle once', async () => {
    const { folder, granted } = setUp({ remembered: rememberedPrompt });
    folder.requestAnswer = 'granted';
    await act(async () => {
      fireEvent.click(screen.getByTestId('reopen-folder'));
      await Promise.resolve();
    });
    expect(granted).toHaveBeenCalledTimes(1);
    // No leave ticket without a controller (`askLeave` not given).
    expect(granted).toHaveBeenCalledWith(folder.root, undefined);
  });

  test('AC-09: when refused, the start screen stays, says so and opens nothing', async () => {
    const { folder, granted } = setUp({ remembered: rememberedPrompt });
    folder.requestAnswer = 'denied';
    await act(async () => {
      fireEvent.click(screen.getByTestId('reopen-folder'));
      await Promise.resolve();
    });
    expect(granted).not.toHaveBeenCalled();
    expect(folder.calls).toEqual(['requestPermission']);
    expect(screen.getByTestId('screen-start')).toBeTruthy();
    expect(screen.getByText('이 폴더를 읽을 권한이 없습니다')).toBeTruthy();
    expect(screen.queryByTestId('reopen-folder')).toBeNull();
    expect(screen.getByTestId('open-folder')).toBeTruthy();
  });

  test('AC-09: when the prompt is dismissed, the reopen button stays', async () => {
    const { folder, granted } = setUp({ remembered: rememberedPrompt });
    folder.requestAnswer = 'prompt';
    await act(async () => {
      fireEvent.click(screen.getByTestId('reopen-folder'));
      await Promise.resolve();
    });
    expect(granted).not.toHaveBeenCalled();
    expect(screen.getByTestId('reopen-folder')).toBeTruthy();
  });

  test('AC-09: clicking twice before the answer asks for permission once', async () => {
    const { folder, granted } = setUp({ remembered: rememberedPrompt });
    let answer: (access: PermissionState) => void = () => undefined;
    let asked = 0;
    const root = folder.root as unknown as {
      requestPermission: () => Promise<PermissionState>;
    };
    root.requestPermission = () => {
      asked += 1;
      return new Promise((resolve) => {
        answer = resolve;
      });
    };
    fireEvent.click(screen.getByTestId('reopen-folder'));
    fireEvent.click(screen.getByTestId('reopen-folder'));
    expect(asked).toBe(1);
    await act(async () => {
      answer('prompt');
      await Promise.resolve();
    });
    // Once answered, the button asks again.
    fireEvent.click(screen.getByTestId('reopen-folder'));
    expect(asked).toBe(2);
    await act(async () => {
      answer('granted');
      await Promise.resolve();
    });
    expect(granted).toHaveBeenCalledTimes(1);
  });

  test('AC-09: a permission request that throws is a refusal, with no unhandled rejection', async () => {
    const { folder, granted } = setUp({ remembered: rememberedPrompt });
    const root = folder.root as unknown as {
      requestPermission: () => Promise<PermissionState>;
    };
    root.requestPermission = () =>
      Promise.reject(
        new DOMException('User activation is required.', 'SecurityError'),
      );
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      await act(async () => {
        fireEvent.click(screen.getByTestId('reopen-folder'));
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    } finally {
      process.off('unhandledRejection', unhandled);
    }
    expect(unhandled).not.toHaveBeenCalled();
    expect(granted).not.toHaveBeenCalled();
    expect(screen.getByText('이 폴더를 읽을 권한이 없습니다')).toBeTruthy();
    expect(screen.queryByTestId('reopen-folder')).toBeNull();
  });

  test('AC-09: a remembered folder that is gone says it was not found and offers no reopen', () => {
    setUp({ remembered: () => ({ name: 'shop', access: 'missing' }) });
    expect(screen.getByText('폴더를 찾지 못했습니다')).toBeTruthy();
    expect(screen.queryByTestId('reopen-folder')).toBeNull();
    expect(screen.getByTestId('open-folder')).toBeTruthy();
  });

  test('an example that could not be fetched is said with its reason (P-15)', () => {
    const { store } = setUp();
    expect(screen.queryByText(/예제를 받지 못했습니다/)).toBeNull();
    act(() => store.setState({ exampleError: 'offline' }));
    expect(screen.getByText('예제를 받지 못했습니다: offline')).toBeTruthy();
    expect(screen.getByTestId('open-example')).toBeTruthy();
  });

  test('AC-16: an unsupported browser shows only the notice, with no button', () => {
    setUp({ win: { isSecureContext: true } });
    expect(screen.getByTestId('screen-unsupported')).toBeTruthy();
    expect(screen.queryByTestId('screen-start')).toBeNull();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(
      screen.getByText(
        '폴더를 직접 여는 기능은 데스크톱 Chrome과 Edge(122 이상)에서만 됩니다',
      ),
    ).toBeTruthy();
  });

  test('AC-16: an insecure context shows only the notice too', () => {
    setUp({ win: { ...supported(), isSecureContext: false } });
    expect(screen.getByTestId('screen-unsupported')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('shows the drop overlay while files are dragged over the window', () => {
    setUp();
    const start = screen.getByTestId('screen-start');
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    fireEvent.dragEnter(start, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByTestId('drop-overlay')).toBeTruthy();
    // Moving onto a child: it is entered before the parent is left.
    const child = screen.getByTestId('open-folder');
    fireEvent.dragEnter(child, { dataTransfer: { types: ['Files'] } });
    fireEvent.dragLeave(start, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByTestId('drop-overlay')).toBeTruthy();
    fireEvent.dragLeave(child, { dataTransfer: { types: ['Files'] } });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    fireEvent.dragEnter(start, { dataTransfer: { types: ['Files'] } });
    fireEvent.drop(start, { dataTransfer: { types: ['Files'] } });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
  });

  test('after a drop the count starts over: the next enter and leave hide the overlay (M29)', () => {
    setUp();
    const start = screen.getByTestId('screen-start');
    const child = screen.getByTestId('open-folder');
    const files = { dataTransfer: { types: ['Files'], items: [] } };
    // Dropped on a child: its parent was never left.
    fireEvent.dragEnter(start, files);
    fireEvent.dragEnter(child, files);
    fireEvent.drop(child, files);
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
    fireEvent.dragEnter(start, files);
    expect(screen.getByTestId('drop-overlay')).toBeTruthy();
    fireEvent.dragLeave(start, files);
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
  });

  test('dragging text shows no drop overlay', () => {
    setUp();
    fireEvent.dragEnter(screen.getByTestId('screen-start'), {
      dataTransfer: { types: ['text/plain'] },
    });
    expect(screen.queryByTestId('drop-overlay')).toBeNull();
  });
});

describe('단계 5 디자인 (F10 FR-17, 부록 J)', () => {
  test('the start screen is a card: the screen title, the lead and the 40px buttons, primary first when a folder waits', () => {
    setUp({ remembered: rememberedPrompt });
    const card = screen.getByTestId('screen-start').querySelector('.card');
    expect(card?.className).toBe('card start-card');
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.className).toBe('start-title');
    expect(card?.contains(title)).toBe(true);
    expect(
      screen.getAllByRole('button').map((button) => button.className),
    ).toEqual(['button primary', 'button', 'button', 'button', 'button']);
    expect(card?.contains(screen.getByTestId('open-example'))).toBe(true);
  });

  test('with no folder waiting, 폴더 열기 is the primary button', () => {
    setUp();
    expect(
      screen.getAllByRole('button').map((button) => button.className),
    ).toEqual(['button primary', 'button', 'button', 'button']);
  });

  test('the unsupported notice is the same card; the drop overlay’s words are a card with the screen title', () => {
    setUp({ win: { ...supported(), isSecureContext: false } });
    const card = screen
      .getByTestId('screen-unsupported')
      .querySelector('.card');
    expect(card?.className).toBe('card start-card');
    expect(card?.querySelector('h1')?.className).toBe('start-title');
  });

  test('the drop overlay holds a card with the screen title', () => {
    setUp();
    fireEvent.dragEnter(screen.getByTestId('screen-start'), {
      dataTransfer: { types: ['Files'] },
    });
    const card = screen.getByTestId('drop-overlay').querySelector('.card');
    expect(card?.className).toBe('card drop-card');
    expect(card?.querySelector('.drop-title')?.textContent).toBe(
      '폴더를 놓으면 엽니다',
    );
  });
});
