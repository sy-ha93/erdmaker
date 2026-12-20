import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { TOAST_TIME } from '../state/edit';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import type { Harness } from '../testing/controller';
import { App } from './App';

// Component tests do not draw the canvas (plan 2장 5).
vi.mock('./canvas/Canvas', () => ({
  // With the real canvas's focus target (tabIndex -1, `canvas`).
  Canvas: () => (
    <div data-testid="canvas-stub">
      <div data-testid="canvas" tabIndex={-1} />
    </div>
  ),
}));

afterEach(tearDownApps);

async function shownApp(): Promise<Harness> {
  const h = await openApp();
  renderWith(h, <App store={h.store} />);
  return h;
}

function conflictOn(h: Harness, paths: string[]) {
  const resolveConflict = vi.fn();
  change(() =>
    h.store.setState({ resolveConflict, dialog: { kind: 'conflict', paths } }),
  );
  return resolveConflict;
}

function unsavedOn(h: Harness) {
  const resolveUnsaved = vi.fn();
  change(() =>
    h.store.setState({ resolveUnsaved, dialog: { kind: 'unsaved' } }),
  );
  return resolveUnsaved;
}

const text = (id: string) =>
  [...screen.getByTestId(id).querySelectorAll('.dialog-text')].map(
    (p) => p.textContent,
  );

describe('충돌 대화상자 (부록 E.3)', () => {
  test('a modal dialog with its title, the paths and two choices', async () => {
    const h = await shownApp();
    conflictOn(h, ['entities/order.yaml', 'layouts/sales.json']);
    const dialog = screen.getByTestId('dialog-conflict');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('dialog', { name: '밖에서 바뀐 파일' })).toBe(
      dialog,
    );
    expect(text('dialog-conflict')[0]).toBe(
      '저장하려던 파일이 이 창 밖에서 바뀌었습니다: entities/order.yaml, layouts/sales.json',
    );
    expect(screen.getByTestId('dialog-conflict-take-theirs').textContent).toBe(
      '밖의 것 받기',
    );
    expect(screen.getByTestId('dialog-conflict-keep-mine').textContent).toBe(
      '내 편집으로 덮어쓰기',
    );
  });

  test('단계 4 리뷰 1회차: what 밖의 것 받기 loses is written out, not a tooltip (E.3)', async () => {
    const h = await shownApp();
    conflictOn(h, ['entities/order.yaml']);
    const note = screen.getByTestId('dialog-conflict-take-theirs-note');
    expect(note.textContent).toBe(
      '밖의 것 받기는 저장하지 않은 편집을 버립니다.',
    );
    expect(screen.getByTestId('dialog-conflict').contains(note)).toBe(true);
    const theirs = screen.getByTestId('dialog-conflict-take-theirs');
    expect(theirs.getAttribute('aria-describedby')).toBe(note.id);
    expect(theirs.hasAttribute('title')).toBe(false);
  });

  test('단계 4 리뷰 2회차: the paths are in the monospace font, each its own element, in a text that may break anywhere', async () => {
    const h = await shownApp();
    const long = `entities/${'e'.repeat(63)}.yaml`;
    conflictOn(h, [long, 'layouts/sales.json']);
    const paths = [
      ...screen.getByTestId('dialog-conflict').querySelectorAll('.dialog-path'),
    ];
    expect(paths.map((path) => path.textContent)).toEqual([
      long,
      'layouts/sales.json',
    ]);
    expect(paths.every((path) => path.closest('.dialog-text') !== null)).toBe(
      true,
    );
    expect(text('dialog-conflict')[0]).toBe(
      `저장하려던 파일이 이 창 밖에서 바뀌었습니다: ${long}, layouts/sales.json`,
    );
  });

  test('three paths at most, then how many more', async () => {
    const h = await shownApp();
    conflictOn(h, ['a.yaml', 'b.yaml', 'c.yaml', 'd.yaml', 'e.yaml']);
    expect(text('dialog-conflict')[0]).toBe(
      '저장하려던 파일이 이 창 밖에서 바뀌었습니다: a.yaml, b.yaml, c.yaml(외 2개)',
    );
    change(() =>
      h.store.setState({
        dialog: { kind: 'conflict', paths: ['a.yaml', 'b.yaml', 'c.yaml'] },
      }),
    );
    expect(text('dialog-conflict')[0]).toBe(
      '저장하려던 파일이 이 창 밖에서 바뀌었습니다: a.yaml, b.yaml, c.yaml',
    );
  });

  test('each button gives its choice to the session', async () => {
    const h = await shownApp();
    const resolve = conflictOn(h, ['entities/order.yaml']);
    fireEvent.click(screen.getByTestId('dialog-conflict-take-theirs'));
    expect(resolve).toHaveBeenLastCalledWith('theirs');
    fireEvent.click(screen.getByTestId('dialog-conflict-keep-mine'));
    expect(resolve).toHaveBeenLastCalledWith('mine');
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  test('no cancel: Escape does nothing; the focus starts inside and Tab stays within', async () => {
    const h = await shownApp();
    const resolve = conflictOn(h, ['entities/order.yaml']);
    const dialog = screen.getByTestId('dialog-conflict');
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(resolve).not.toHaveBeenCalled();
    expect(screen.getByTestId('dialog-conflict')).toBe(dialog);
    const theirs = screen.getByTestId('dialog-conflict-take-theirs');
    const mine = screen.getByTestId('dialog-conflict-keep-mine');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(theirs);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(mine);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(theirs);
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(mine);
  });

  test('단계 4 리뷰 1회차: focus moved outside while it is up is pulled back in (FR-16)', async () => {
    const h = await shownApp();
    conflictOn(h, ['entities/order.yaml']);
    const dialog = screen.getByTestId('dialog-conflict');
    const outside = screen.getByTestId('fit-view');
    act(() => outside.focus());
    expect(document.activeElement).not.toBe(outside);
    expect(dialog.contains(document.activeElement)).toBe(true);
    // Once it is closed the focus is free again.
    change(() => h.store.setState({ dialog: null }));
    act(() => outside.focus());
    expect(document.activeElement).toBe(outside);
  });

  test('단계 4 리뷰 1회차: over the delete dialog it takes the focus, with no tug between the two', async () => {
    const h = await shownApp();
    change(() => h.store.getState().revealEntity('order'));
    change(() => h.store.getState().askDelete('order'));
    expect(screen.getByTestId('dialog-delete')).toBeTruthy();
    conflictOn(h, ['entities/order.yaml']);
    const conflict = screen.getByTestId('dialog-conflict');
    expect(conflict.contains(document.activeElement)).toBe(true);
    act(() => screen.getByTestId('dialog-conflict-keep-mine').focus());
    expect(document.activeElement).toBe(
      screen.getByTestId('dialog-conflict-keep-mine'),
    );
  });

  test('while it is up the save state reads conflict; it goes with the dialog and the focus goes back', async () => {
    const h = await shownApp();
    const before = screen.getByTestId('fit-view');
    before.focus();
    conflictOn(h, ['entities/order.yaml']);
    expect(screen.getByTestId('sync-status').getAttribute('data-state')).toBe(
      'conflict',
    );
    change(() => h.store.setState({ dialog: null }));
    expect(screen.queryByTestId('dialog-conflict')).toBeNull();
    expect(
      screen.getByTestId('sync-status').getAttribute('data-state'),
    ).not.toBe('conflict');
    expect(document.activeElement).toBe(before);
  });
});

describe('저장하지 않은 편집 대화상자 (부록 E.3)', () => {
  test('a modal dialog with its title, text and two choices; the focus at 취소', async () => {
    const h = await shownApp();
    unsavedOn(h);
    const dialog = screen.getByTestId('dialog-unsaved');
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('dialog', { name: '저장하지 않은 편집' })).toBe(
      dialog,
    );
    expect(text('dialog-unsaved')).toEqual([
      '파일에 쓰지 못한 편집이 있습니다. 옮기면 그 편집은 없어집니다.',
    ]);
    expect(screen.getByTestId('dialog-unsaved-discard').textContent).toBe(
      '버리고 옮기기',
    );
    expect(
      screen
        .getByTestId('dialog-unsaved-discard')
        .classList.contains('destructive'),
    ).toBe(true);
    expect(screen.getByTestId('dialog-unsaved-cancel').textContent).toBe(
      '취소',
    );
    expect(document.activeElement).toBe(
      screen.getByTestId('dialog-unsaved-cancel'),
    );
  });

  test('버리고 옮기기, 취소 and Escape give their choice', async () => {
    const h = await shownApp();
    const resolve = unsavedOn(h);
    fireEvent.click(screen.getByTestId('dialog-unsaved-discard'));
    expect(resolve).toHaveBeenLastCalledWith('discard');
    fireEvent.click(screen.getByTestId('dialog-unsaved-cancel'));
    expect(resolve).toHaveBeenLastCalledWith('cancel');
    fireEvent.keyDown(screen.getByTestId('dialog-unsaved-cancel'), {
      key: 'Escape',
    });
    expect(resolve).toHaveBeenCalledTimes(3);
    expect(resolve).toHaveBeenLastCalledWith('cancel');
  });

  test('Tab stays within', async () => {
    const h = await shownApp();
    unsavedOn(h);
    const discard = screen.getByTestId('dialog-unsaved-discard');
    const cancel = screen.getByTestId('dialog-unsaved-cancel');
    fireEvent.keyDown(cancel, { key: 'Tab' });
    expect(document.activeElement).toBe(discard);
    fireEvent.keyDown(discard, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });
});

describe('토스트의 상태 영역', () => {
  test('a refusal brings a second status region; expiry takes it away', async () => {
    const h = await shownApp();
    expect(screen.getAllByRole('status')).toHaveLength(1);
    change(() => h.store.getState().refuse('entity "x" does not exist'));
    expect(screen.getAllByRole('status')).toHaveLength(2);
    expect(screen.getByTestId('toast').textContent).toContain(
      '고치지 못했습니다: entity "x" does not exist',
    );
    await act(() => h.clock.advance(TOAST_TIME));
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  test('단계 4 리뷰 1회차: it is drawn in the canvas region, not over the whole window (FR-16)', async () => {
    const h = await shownApp();
    change(() => h.store.getState().refuse('boom'));
    expect(
      screen.getByTestId('canvas-region').contains(screen.getByTestId('toast')),
    ).toBe(true);
  });

  test('단계 4 리뷰 2회차: a legend that comes after the toast is kept clear of, and folding it places the toast again', async () => {
    // A ResizeObserver the test drives: what each watches, and a way to fire it.
    const observers: { watched: Set<Element>; run(): void }[] = [];
    class FakeResizeObserver {
      watched = new Set<Element>();
      constructor(private readonly callback: () => void) {
        observers.push({ watched: this.watched, run: () => this.callback() });
      }
      observe(element: Element) {
        this.watched.add(element);
      }
      unobserve(element: Element) {
        this.watched.delete(element);
      }
      disconnect() {
        this.watched.clear();
      }
    }
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    try {
      const h = await shownApp();
      const region = screen.getByTestId('canvas-region');
      const rect = (top: number, height: number) =>
        ({ top, bottom: top + height, height }) as DOMRect;
      region.getBoundingClientRect = () => rect(0, 700);
      change(() => h.store.getState().refuse('boom'));
      const toast = screen.getByTestId('toast');
      expect(toast.style.bottom).toBe('24px');
      // The legend is drawn later (the canvas comes after the toast).
      const legend = document.createElement('div');
      legend.dataset.testid = 'legend';
      let legendTop = 700 - 149;
      legend.getBoundingClientRect = () => rect(legendTop, 700 - legendTop);
      await act(async () => {
        region.append(legend);
        await Promise.resolve();
      });
      expect(toast.style.bottom).toBe(`${149 + 16}px`);
      expect(observers.some((o) => o.watched.has(legend))).toBe(true);
      // Folded, the legend is its button only.
      legendTop = 700 - 40;
      act(() => {
        for (const o of observers) if (o.watched.has(legend)) o.run();
      });
      expect(toast.style.bottom).toBe(`${40 + 16}px`);
      legend.remove();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('its close button takes it away at once', async () => {
    const h = await shownApp();
    change(() => h.store.getState().refuse('boom'));
    fireEvent.click(screen.getByTestId('toast-close'));
    expect(h.store.getState().toast).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });
});

describe('단계 5 리뷰 1회차: 토스트가 사라질 때의 초점 (FR-16, AC-25)', () => {
  /** The toast's close, focused as Tab would leave it. */
  function focusClose(): HTMLElement {
    const close = screen.getByTestId('toast-close');
    act(() => close.focus());
    expect(document.activeElement).toBe(close);
    return close;
  }

  test('closed by its button with the focus on it: the focus goes back to where it was before the toast', async () => {
    const h = await shownApp();
    const before = screen.getByTestId('search-input');
    act(() => before.focus());
    change(() => h.store.getState().refuse('boom'));
    fireEvent.click(focusClose());
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  test('expired with the focus in it, nothing focused before it: the canvas', async () => {
    const h = await shownApp();
    expect(document.activeElement).toBe(document.body);
    change(() => h.store.getState().refuse('boom'));
    focusClose();
    await act(() => h.clock.advance(TOAST_TIME));
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId('canvas'));
  });

  test('replaced by the next refusal with the focus in it: back where it was; the new toast is shown', async () => {
    const h = await shownApp();
    const before = screen.getByTestId('search-input');
    act(() => before.focus());
    change(() => h.store.getState().refuse('first'));
    focusClose();
    change(() => h.store.getState().refuse('second'));
    expect(screen.getByTestId('toast').textContent).toContain('second');
    expect(document.activeElement).toBe(before);
  });

  test('the element before it gone, closed with the focus in it: the canvas', async () => {
    const h = await shownApp();
    const gone = document.createElement('button');
    document.body.append(gone);
    act(() => gone.focus());
    change(() => h.store.getState().refuse('boom'));
    focusClose();
    gone.remove();
    fireEvent.click(screen.getByTestId('toast-close'));
    expect(document.activeElement).toBe(screen.getByTestId('canvas'));
  });

  test('gone with the focus elsewhere: the focus stays where it is', async () => {
    const h = await shownApp();
    change(() => h.store.getState().refuse('boom'));
    const elsewhere = screen.getByTestId('search-input');
    act(() => elsewhere.focus());
    await act(() => h.clock.advance(TOAST_TIME));
    expect(screen.queryByTestId('toast')).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });
});
