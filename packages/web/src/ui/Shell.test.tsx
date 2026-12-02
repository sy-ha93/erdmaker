import { screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import { App } from './App';
import { Shell } from './Shell';

afterEach(tearDownApps);

describe('화면 틀', () => {
  test('an opened folder shows the four regions', async () => {
    const h = await openApp();
    renderWith(h, <App store={h.store} />);
    for (const id of [
      'app-shell',
      'top-bar',
      'left-panel',
      'canvas-region',
      'right-panel',
    ]) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    expect(screen.queryByTestId('screen-start')).toBeNull();
  });

  test('the top bar comes first, then the bands, then the left panel, the canvas and the right panel', async () => {
    const h = await openApp();
    change(() => h.store.setState({ notices: [{ kind: 'notation' }] }));
    renderWith(h, <Shell />);
    const shell = screen.getByTestId('app-shell');
    const order = [...shell.querySelectorAll('[data-testid]')]
      .map((element) => element.getAttribute('data-testid'))
      .filter((id) =>
        [
          'top-bar',
          'notice-notation',
          'left-panel',
          'canvas-region',
          'right-panel',
        ].includes(id ?? ''),
      );
    expect(order).toEqual([
      'top-bar',
      'notice-notation',
      'left-panel',
      'canvas-region',
      'right-panel',
    ]);
  });

  test('the right panel is as wide as the state says (420 by default)', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    expect(screen.getByTestId('right-panel').style.width).toBe('420px');
    change(() => h.store.setState({ rightPanelWidth: 500 }));
    expect(screen.getByTestId('right-panel').style.width).toBe('500px');
  });

  test('the canvas place names the open tab until the canvas comes', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    const region = screen.getByTestId('canvas-region');
    expect(region.textContent).toBe('상품');
    change(() => h.store.getState().openTab('*'));
    expect(region.textContent).toBe('전체');
  });

  test('the start screen has no frame', async () => {
    const h = await openApp();
    change(() => h.store.setState({ status: 'start', folder: null }));
    renderWith(h, <App store={h.store} />);
    expect(screen.queryByTestId('app-shell')).toBeNull();
    expect(screen.getByTestId('screen-start')).toBeTruthy();
  });
});
