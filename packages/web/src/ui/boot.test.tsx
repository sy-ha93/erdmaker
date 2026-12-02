import { render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAppStore } from '../state/store';
import { App } from './App';

describe('첫 화면', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('renders the app without console errors', () => {
    const errors = vi.spyOn(console, 'error');
    const { container } = render(
      <App store={createAppStore({ win: window })} />,
    );
    expect(container.childElementCount).toBeGreaterThan(0);
    expect(errors).not.toHaveBeenCalled();
  });

  test('does not change the document language and starts from a clean document', () => {
    const before = document.documentElement.lang;
    render(<App store={createAppStore({ win: window })} />);
    // One render container: the previous test's render was unmounted and removed (test-setup.ts).
    expect(document.body.childElementCount).toBe(1);
    expect(document.documentElement.lang).toBe(before);
  });
});
