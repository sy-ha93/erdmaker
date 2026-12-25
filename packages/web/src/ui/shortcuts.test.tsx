import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import type { Harness } from '../testing/controller';
import { App } from './App';
import { editShortcut, isMac } from './shortcuts';

// Component tests do not draw the canvas (plan 2장 5): a stand-in with a
// focusable box and a focusable pane, as React Flow's are, and the buttons
// React Flow's panels hold inside the canvas (zoom, legend) and a panel's
// body that takes no focus of its own.
vi.mock('./canvas/Canvas', () => ({
  Canvas: () => (
    <div className="canvas" data-testid="canvas" tabIndex={-1}>
      <div className="react-flow__node" data-testid="node-order" tabIndex={0}>
        <div className="entity-box" data-testid="node-order-box" />
      </div>
      <div className="react-flow__panel">
        <button type="button" data-testid="zoom-in">
          +
        </button>
        <button type="button" data-testid="legend-toggle">
          범례
        </button>
        {/* A panel's body that takes no focus (the minimap, the legend's list). */}
        <div data-testid="panel-body" />
      </div>
    </div>
  ),
}));

afterEach(tearDownApps);

describe('단축키의 판정 (F10 FR-08·10, 결정 19)', () => {
  const key = (init: Partial<KeyboardEvent>) =>
    ({
      key: '',
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...init,
    }) as KeyboardEvent;

  test.each([
    [{ key: 'z', ctrlKey: true }, false, 'undo'],
    [{ key: 'Z', ctrlKey: true, shiftKey: true }, false, 'redo'],
    [{ key: 'y', ctrlKey: true }, false, 'redo'],
    [{ key: 'z', metaKey: true }, true, 'undo'],
    [{ key: 'z', metaKey: true, shiftKey: true }, true, 'redo'],
    [{ key: 'y', metaKey: true }, true, 'redo'],
    [{ key: 'z', metaKey: true }, false, null],
    [{ key: 'z', ctrlKey: true }, true, null],
    [{ key: 'z', ctrlKey: true, altKey: true }, false, null],
    [{ key: 'y', ctrlKey: true, shiftKey: true }, false, null],
    [{ key: 'z' }, false, null],
    [{ key: 'Delete' }, false, 'delete'],
    [{ key: 'Backspace' }, false, 'delete'],
    [{ key: 'Delete', ctrlKey: true }, false, null],
    [{ key: 'Backspace', shiftKey: true }, false, null],
  ] as const)('%o on Mac %s: %s', (init, mac, expected) => {
    expect(editShortcut(key(init), mac)).toBe(expected);
  });

  test('macOS is a platform starting with Mac', () => {
    expect(isMac('MacIntel')).toBe(true);
    expect(isMac('Win32')).toBe(false);
    expect(isMac('Linux x86_64')).toBe(false);
  });
});

/** The example drawn by `App`, `order` chosen and its name edited once. */
async function edited(): Promise<Harness> {
  const h = await openApp();
  renderWith(h, <App store={h.store} />);
  change(() => h.store.getState().revealEntity('order'));
  await act(async () => {
    await h.store.getState().execute({
      type: 'entity.update',
      id: 'order',
      set: { name: '주문서' },
    });
  });
  await act(() => h.settle());
  return h;
}

const orderName = (h: Harness) =>
  h.store
    .getState()
    .loaded!.model.entities.find((item) => item.data.id === 'order')!.data.name;

/** A key pressed on `target`; whether the app took it. */
async function press(
  h: Harness,
  target: Element,
  init: Partial<KeyboardEventInit>,
): Promise<boolean> {
  const event = createEvent.keyDown(target, init);
  await act(async () => {
    fireEvent(target, event);
    await Promise.resolve();
  });
  await act(() => h.settle());
  return event.defaultPrevented;
}

describe('실행 취소·다시 실행의 단축키 (F10 FR-08, AC-12)', () => {
  test('Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo, from the page', async () => {
    const h = await edited();
    expect(await press(h, document.body, { key: 'z', ctrlKey: true })).toBe(
      true,
    );
    expect(orderName(h)).toBe('주문');
    expect(
      await press(h, document.body, {
        key: 'Z',
        ctrlKey: true,
        shiftKey: true,
      }),
    ).toBe(true);
    expect(orderName(h)).toBe('주문서');
    await press(h, document.body, { key: 'z', ctrlKey: true });
    expect(await press(h, document.body, { key: 'y', ctrlKey: true })).toBe(
      true,
    );
    expect(orderName(h)).toBe('주문서');
  });

  test('a button with the focus (a closed cell) does not keep the app from undoing', async () => {
    const h = await edited();
    await press(h, screen.getByTestId('entity-delete'), {
      key: 'z',
      ctrlKey: true,
    });
    expect(orderName(h)).toBe('주문');
  });

  test('in an input, a text box or a select the key is the browser’s', async () => {
    const h = await edited();
    for (const id of [
      'search-input',
      'entity-field-name',
      'entity-field-definition',
      'entity-field-scope',
    ]) {
      const target = screen.getByTestId(id);
      expect(target.tagName, id).toMatch(/^(INPUT|TEXTAREA|SELECT)$/);
      expect(await press(h, target, { key: 'z', ctrlKey: true }), id).toBe(
        false,
      );
      expect(orderName(h), id).toBe('주문서');
    }
  });

  test('in the chat’s input with nothing typed it undoes: the focus is there after 적용 (U-27)', async () => {
    const h = await edited();
    const input = document.createElement('textarea');
    input.dataset.testid = 'chat-input';
    document.body.append(input);
    input.value = '적던 말';
    expect(await press(h, input, { key: 'z', ctrlKey: true })).toBe(false);
    expect(orderName(h)).toBe('주문서');
    input.value = '';
    expect(await press(h, input, { key: 'z', ctrlKey: true })).toBe(true);
    expect(orderName(h)).toBe('주문');
    input.remove();
  });

  test('with a dialog open the app takes no key', async () => {
    const h = await edited();
    fireEvent.click(screen.getByTestId('entity-delete'));
    const cancel = screen.getByTestId('dialog-delete-cancel');
    expect(await press(h, cancel, { key: 'z', ctrlKey: true })).toBe(false);
    expect(orderName(h)).toBe('주문서');
  });
});

describe('캔버스의 Delete·Backspace (F10 FR-10, AC-11)', () => {
  async function chosen(): Promise<Harness> {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    change(() => h.store.getState().revealEntity('order'));
    return h;
  }

  test.each(['Delete', 'Backspace'])(
    '%s on the chosen box opens the delete dialog for it; nothing runs yet',
    async (key) => {
      const h = await chosen();
      const box = screen.getByTestId('node-order');
      box.focus();
      expect(await press(h, box, { key })).toBe(true);
      expect(screen.getByTestId('dialog-delete').textContent).toContain(
        '주문 지우기',
      );
      expect(document.activeElement).toBe(
        screen.getByTestId('dialog-delete-cancel'),
      );
      expect(
        h.controller.commands().filter((entry) => entry.kind === 'execute'),
      ).toHaveLength(0);
    },
  );

  test('on the pane too; the dialog’s 모델에서 지우기 runs entity.delete; 취소 gives the focus back', async () => {
    const h = await chosen();
    const pane = screen.getByTestId('canvas');
    pane.focus();
    await press(h, pane, { key: 'Delete' });
    fireEvent.click(screen.getByTestId('dialog-delete-cancel'));
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
    expect(document.activeElement).toBe(pane);
    await press(h, pane, { key: 'Delete' });
    await act(async () => {
      fireEvent.click(screen.getByTestId('dialog-delete-entity'));
      await Promise.resolve();
    });
    await act(() => h.settle());
    expect(
      h.store
        .getState()
        .loaded!.model.entities.some((item) => item.data.id === 'order'),
    ).toBe(false);
    expect(h.store.getState().deleting).toBeNull();
  });

  test('outside the canvas (a list, the body), with nothing chosen or the model not editable: nothing', async () => {
    const h = await chosen();
    expect(await press(h, document.body, { key: 'Delete' })).toBe(false);
    const list = screen.getByTestId('entity-delete');
    expect(await press(h, list, { key: 'Backspace' })).toBe(false);
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
    const box = screen.getByTestId('node-order');
    change(() => h.store.getState().select(null));
    expect(await press(h, box, { key: 'Delete' })).toBe(false);
    change(() => h.store.getState().revealEntity('order'));
    change(() => h.store.setState({ dialog: { kind: 'unsaved' } }));
    expect(await press(h, box, { key: 'Delete' })).toBe(false);
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
  });

  test('단계 4 리뷰 1회차: the zoom and legend buttons inside the canvas are not the canvas', async () => {
    const h = await chosen();
    for (const id of ['zoom-in', 'legend-toggle']) {
      const button = screen.getByTestId(id);
      button.focus();
      for (const key of ['Delete', 'Backspace']) {
        expect(await press(h, button, { key }), `${id} ${key}`).toBe(false);
        expect(
          screen.queryByTestId('dialog-delete'),
          `${id} ${key}`,
        ).toBeNull();
      }
    }
    // A key from inside the box (its own content) is still the box's.
    expect(
      await press(h, screen.getByTestId('node-order-box'), { key: 'Delete' }),
    ).toBe(true);
    expect(screen.getByTestId('dialog-delete')).toBeTruthy();
  });

  test('단계 4 리뷰 2회차: a press on the minimap or the legend puts the focus on the canvas, but Delete there is not the canvas’s', async () => {
    const h = await chosen();
    const canvas = screen.getByTestId('canvas');
    // The browser focuses the nearest focusable ancestor: the canvas.
    const pressAt = (target: Element) => {
      fireEvent.pointerDown(target);
      canvas.focus();
    };
    pressAt(screen.getByTestId('panel-body'));
    for (const key of ['Delete', 'Backspace']) {
      expect(await press(h, canvas, { key }), key).toBe(false);
      expect(screen.queryByTestId('dialog-delete'), key).toBeNull();
    }
    // A press on the pane makes it the canvas's again.
    pressAt(canvas);
    expect(await press(h, canvas, { key: 'Delete' })).toBe(true);
    expect(screen.getByTestId('dialog-delete')).toBeTruthy();
  });

  test('the entity form’s 지우기 opens the same dialog; it goes when the entity does', async () => {
    const h = await chosen();
    fireEvent.click(screen.getByTestId('entity-delete'));
    expect(h.store.getState().deleting).toBe('order');
    expect(screen.getAllByTestId('dialog-delete')).toHaveLength(1);
    await act(async () => {
      await h.store.getState().execute({ type: 'entity.delete', id: 'order' });
    });
    await act(() => h.settle());
    expect(screen.queryByTestId('dialog-delete')).toBeNull();
    expect(h.store.getState().deleting).toBeNull();
  });
});
