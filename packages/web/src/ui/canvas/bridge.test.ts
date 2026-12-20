import { describe, expect, test } from 'vitest';
import { createCanvasBridge } from './bridge';

describe('캔버스의 가운데 (F10 FR-09)', () => {
  test('none until a canvas serves it; the last served wins; taking back an old one keeps the new', () => {
    const bridge = createCanvasBridge();
    expect(bridge.flowCenter()).toBeNull();
    const first = bridge.serve(() => ({ x: 1, y: 2 }));
    expect(bridge.flowCenter()).toEqual({ x: 1, y: 2 });
    const second = bridge.serve(() => ({ x: 3, y: 4 }));
    first();
    expect(bridge.flowCenter()).toEqual({ x: 3, y: 4 });
    second();
    expect(bridge.flowCenter()).toBeNull();
  });
});
