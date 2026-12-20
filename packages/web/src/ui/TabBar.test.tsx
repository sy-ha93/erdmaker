import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import type { Harness } from '../testing/controller';
import { newEntityBatch } from '../view/edit-commands';
import { Shell } from './Shell';
import { TabBar } from './TabBar';

// Component tests do not draw the canvas (plan 2장 5).
vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);

/** The tab bar's tabs as `data-testid`s, in order (the right panel has tabs too). */
const tabIds = () =>
  within(screen.getByTestId('tab-bar'))
    .getAllByRole('tab')
    .map((element) => element.getAttribute('data-testid'));

describe('탭 줄', () => {
  test('the open tabs in the order opened, as a tablist; the open one selected', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('sales'));
    change(() => h.store.getState().openTab('*'));
    expect(screen.getByTestId('tab-bar').getAttribute('role')).toBe('tablist');
    expect(tabIds()).toEqual(['tab-area-catalog', 'tab-area-sales', 'tab-all']);
    expect(screen.getByTestId('tab-area-catalog').textContent).toBe('상품');
    expect(screen.getByTestId('tab-area-sales').textContent).toBe('주문');
    expect(screen.getByTestId('tab-all').textContent).toBe('전체');
    expect(
      screen
        .getAllByRole('tab')
        .map((element) => element.getAttribute('aria-selected')),
    ).toEqual(['false', 'false', 'true']);
  });

  test('clicking a tab opens it; the tab count does not change', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('party'));
    await userEvent.click(screen.getByTestId('tab-area-catalog'));
    expect(h.store.getState().activeTab).toBe('catalog');
    expect(h.store.getState().tabs).toEqual(['catalog', 'party']);
    expect(
      screen.getByTestId('tab-area-catalog').getAttribute('aria-selected'),
    ).toBe('true');
  });

  test('each tab has a close button; closing the open one opens its left neighbour', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('*'));
    change(() => h.store.getState().openTab('sales'));
    expect(screen.getByTestId('tab-all-close')).toBeTruthy();
    expect(
      screen.getByTestId('tab-area-sales-close').getAttribute('aria-label'),
    ).toBe('주문 닫기');
    await userEvent.click(screen.getByTestId('tab-area-sales-close'));
    expect(h.store.getState().tabs).toEqual(['catalog', '*']);
    expect(h.store.getState().activeTab).toBe('*');
    expect(screen.queryByTestId('tab-area-sales')).toBeNull();
  });

  test('the last tab left cannot be closed: it has no close button', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('party'));
    await userEvent.click(screen.getByTestId('tab-area-party-close'));
    expect(tabIds()).toEqual(['tab-area-catalog']);
    expect(screen.queryByTestId('tab-area-catalog-close')).toBeNull();
    expect(h.store.getState().tabs).toEqual(['catalog']);
  });

  test('the right and left arrows go to the next and previous tab, around the ends, and move the focus', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('sales'));
    change(() => h.store.getState().openTab('party'));
    const party = screen.getByTestId('tab-area-party');
    party.focus();
    fireEvent.keyDown(party, { key: 'ArrowRight' });
    expect(h.store.getState().activeTab).toBe('catalog');
    expect(document.activeElement).toBe(screen.getByTestId('tab-area-catalog'));
    fireEvent.keyDown(screen.getByTestId('tab-area-catalog'), {
      key: 'ArrowLeft',
    });
    expect(h.store.getState().activeTab).toBe('party');
    fireEvent.keyDown(screen.getByTestId('tab-area-party'), {
      key: 'ArrowLeft',
    });
    expect(h.store.getState().activeTab).toBe('sales');
    expect(document.activeElement).toBe(screen.getByTestId('tab-area-sales'));
    expect(h.store.getState().tabs).toEqual(['catalog', 'sales', 'party']);
  });

  test('only the open tab is in the Tab order', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => h.store.getState().openTab('sales'));
    expect(
      screen.getAllByRole('tab').map((element) => element.tabIndex),
    ).toEqual([-1, 0]);
  });

  test('the shell shows the tab bar of the open folder with its tabs', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    expect(tabIds()).toEqual(['tab-area-catalog']);
    change(() => h.store.getState().openTab('*'));
    expect(tabIds()).toEqual(['tab-area-catalog', 'tab-all']);
  });
});

describe('엔터티 추가 (F10 FR-09, AC-20·22·23, 4.03)', () => {
  const fields = { id: 'delivery', name: '배송', physicalName: 'DELIVERY' };
  const add = () => screen.getByTestId('add-entity');

  /** Clicks within act, letting the edit settle. */
  async function clickIn(h: Harness, element: HTMLElement) {
    await act(async () => {
      fireEvent.click(element);
      await Promise.resolve();
    });
    await act(() => h.settle());
  }

  test('add-entity ends the tab row, outside the tablist, named 엔터티 추가', async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    const list = screen.getByTestId('tab-bar');
    expect(list.contains(add())).toBe(false);
    expect(
      list.compareDocumentPosition(add()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(add().tagName).toBe('BUTTON');
    expect(add().textContent).toBe('엔터티 추가');
    expect(add().getAttribute('aria-disabled')).toBeNull();
  });

  test('aria-disabled while the model cannot be edited (decision 25); its click opens nothing', async () => {
    const denied = await openApp(undefined, { writeAccess: 'denied' });
    const asking = await openApp();
    change(() => asking.store.setState({ dialog: { kind: 'unsaved' } }));
    for (const h of [denied, asking]) {
      const { unmount } = renderWith(h, <TabBar />);
      expect(add().getAttribute('aria-disabled')).toBe('true');
      fireEvent.click(add());
      expect(h.store.getState().newEntity).toBeNull();
      unmount();
    }
  });

  test('a click opens the form on the attributes tab and keeps the chosen entity (FR-09)', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    change(() => {
      h.store.getState().revealEntity('order');
      h.store.getState().setRightTab('issues');
    });
    fireEvent.click(add());
    expect(h.store.getState().rightTab).toBe('attributes');
    expect(screen.getByTestId('new-entity-form')).toBeTruthy();
    expect(h.store.getState().selection).toEqual({ entity: 'order' });
  });

  test("the form's command: the batch of the tab open at the click, its grid pinned at the tab's level", async () => {
    const h = await openApp();
    renderWith(h, <TabBar />);
    change(() => {
      h.store.getState().openTab('party');
      h.store.getState().setLevel('entity');
    });
    fireEvent.click(add());
    change(() => h.store.getState().openTab('sales'));
    const model = h.store.getState().loaded!.model;
    expect(h.store.getState().newEntity!.make(fields)).toEqual(
      newEntityBatch(model, 'party', 'entity', null, fields),
    );
  });

  test('만들기: the entity is in the tab, revealed past the filter and chosen; the focus goes to attr-add', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    change(() => {
      h.store.getState().openTab('party');
      h.store.getState().setSchemaFilter('crm');
    });
    fireEvent.click(add());
    fireEvent.change(screen.getByTestId('new-entity-name'), {
      target: { value: '배송' },
    });
    fireEvent.change(screen.getByTestId('new-entity-physical'), {
      target: { value: 'DELIVERY' },
    });
    await clickIn(h, screen.getByTestId('new-entity-create'));
    const state = h.store.getState();
    const party = state.loaded!.model.subjectAreas.find(
      (area) => area.data.id === 'party',
    )!.data;
    expect(party.entities).toContain('delivery');
    expect(state.selection).toEqual({ entity: 'delivery' });
    expect(state.schemaFilter).toBeUndefined();
    expect(state.newEntity).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByTestId('attr-add')),
    );
  });

  test('단계 4 리뷰 1회차: a dialog that opens as the entity is made keeps the focus; attr-add never takes it (FR-16)', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    // The save behind the create meets a file changed outside: the conflict
    // dialog opens before the form's delayed focus on attr-add runs.
    const execute = h.store.getState().execute;
    h.store.setState({
      execute: async (command) => {
        const result = await execute(command);
        h.store.setState({
          resolveConflict: vi.fn(),
          dialog: { kind: 'conflict', paths: ['entities/delivery.yaml'] },
        });
        return result;
      },
    });
    fireEvent.click(add());
    fireEvent.change(screen.getByTestId('new-entity-name'), {
      target: { value: '배송' },
    });
    fireEvent.change(screen.getByTestId('new-entity-physical'), {
      target: { value: 'DELIVERY' },
    });
    let attrAddFocused = false;
    const onFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.getAttribute('data-testid') === 'attr-add'
      ) {
        attrAddFocused = true;
      }
    };
    document.addEventListener('focusin', onFocusIn);
    try {
      await clickIn(h, screen.getByTestId('new-entity-create'));
      const dialog = screen.getByTestId('dialog-conflict');
      // Two frames: the form's requestAnimationFrame has had its turn.
      for (let frame = 0; frame < 2; frame += 1) {
        await act(
          () =>
            new Promise<void>((done) => requestAnimationFrame(() => done())),
        );
      }
      expect(screen.getByTestId('attr-add')).toBeTruthy();
      expect(attrAddFocused).toBe(false);
      expect(dialog.contains(document.activeElement)).toBe(true);
    } finally {
      document.removeEventListener('focusin', onFocusIn);
    }
  });

  test('a second click while the form is open keeps what was typed, takes the new tab, and puts the focus on the logical name', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    fireEvent.click(add());
    const name = screen.getByTestId('new-entity-name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: '배송' } });
    screen.getByTestId('new-entity-cancel').focus();
    change(() => h.store.getState().openTab('party'));
    fireEvent.click(add());
    expect(
      (screen.getByTestId('new-entity-name') as HTMLInputElement).value,
    ).toBe('배송');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByTestId('new-entity-name'),
      ),
    );
    const model = h.store.getState().loaded!.model;
    expect(h.store.getState().newEntity!.make(fields)).toEqual(
      newEntityBatch(model, 'party', 'attribute', null, fields),
    );
  });
});
