import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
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
