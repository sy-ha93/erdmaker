import { screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import { App } from './App';
import { Shell } from './Shell';
import { DEFAULT_WINDOW_WIDTH, setWindowWidth } from '../testing/viewport';

// Component tests do not draw the canvas (plan 2장 5).
vi.mock('./canvas/Canvas', () => ({
  Canvas: () => <div data-testid="canvas-stub" />,
}));

afterEach(tearDownApps);
afterEach(() => setWindowWidth(DEFAULT_WINDOW_WIDTH));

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
    // A window wide enough for 500 beside the left panel and a 360px canvas
    // (happy-dom's 1024px draws at most 363: F10 단계 4 리뷰 3회차).
    setWindowWidth(1440);
    const h = await openApp();
    renderWith(h, <Shell />);
    expect(screen.getByTestId('right-panel').style.width).toBe('420px');
    change(() => h.store.setState({ rightPanelWidth: 500 }));
    expect(screen.getByTestId('right-panel').style.width).toBe('500px');
  });

  test('a shown model puts the tab bar over the canvas in the canvas region', async () => {
    const h = await openApp();
    renderWith(h, <Shell />);
    const region = screen.getByTestId('canvas-region');
    const ids = [...region.querySelectorAll('[data-testid]')]
      .map((element) => element.getAttribute('data-testid'))
      .filter((id) => id === 'tab-bar' || id === 'canvas-stub');
    expect(ids).toEqual(['tab-bar', 'canvas-stub']);
    change(() => h.store.setState({ status: 'model-error' }));
    expect(screen.queryByTestId('tab-bar')).toBeNull();
    expect(screen.queryByTestId('canvas-stub')).toBeNull();
    expect(region.textContent).toBe('모델을 읽지 못했습니다');
  });

  test('the start screen has no frame', async () => {
    const h = await openApp();
    change(() => h.store.setState({ status: 'start', folder: null }));
    renderWith(h, <App store={h.store} />);
    expect(screen.queryByTestId('app-shell')).toBeNull();
    expect(screen.getByTestId('screen-start')).toBeTruthy();
  });
});
