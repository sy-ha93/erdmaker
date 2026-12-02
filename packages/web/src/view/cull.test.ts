import { describe, expect, test } from 'vitest';
import {
  lineBounds,
  overlaps,
  screenTiles,
  tileBounds,
  tileKey,
  tileSize,
  visibleLines,
} from './cull';
import { loop, routeLines } from './routes';

const p = (x: number, y: number) => ({ x, y });
/** The screen of appendix E.7's runs: 1000 × 600. */
const W = 1000;
const H = 600;

describe('관계선 층의 고르기 (부록 E.7)', () => {
  test('the tile side: 512 at zoom 1 and above, doubling as the zoom halves', () => {
    expect(tileSize(1)).toBe(512);
    expect(tileSize(2)).toBe(512);
    expect(tileSize(0.5)).toBe(1024);
    expect(tileSize(0.4)).toBe(2048);
    expect(tileSize(0.05)).toBe(16384);
  });

  test('the screen widened to the tile lines and its key "t,c0,r0,c1,r1"', () => {
    const tiles = screenTiles({ x: 0, y: 0, zoom: 1 }, W, H);
    expect(tileKey(tiles)).toBe('512,0,0,2,2');
    expect(tileBounds(tiles)).toEqual({
      left: 0,
      top: 0,
      right: 1024,
      bottom: 1024,
    });
    const far = screenTiles({ x: 1200, y: -800, zoom: 0.4 }, W, H);
    // Flow [-3000, 2000, -500, 3500] on tiles of 2048.
    expect(tileKey(far)).toBe('2048,-2,0,0,2');
  });

  test('the key stays while the screen moves within the tiles, and changes when it crosses a line', () => {
    const key = (x: number, y: number) =>
      tileKey(screenTiles({ x, y, zoom: 1 }, W, H));
    expect(key(-10, 0)).toBe(key(0, 0));
    expect(key(-20, -300)).toBe(key(0, 0));
    expect(key(-100, 0)).not.toBe(key(0, 0));
  });

  test('a line’s rectangle is its points’ grown by 40', () => {
    expect(lineBounds([p(196, 40), p(1500, 40), p(1500, 2040)])).toEqual({
      left: 156,
      top: 0,
      right: 1540,
      bottom: 2080,
    });
    expect(
      overlaps(
        { left: 0, top: 0, right: 10, bottom: 10 },
        { left: 10, top: 10, right: 20, bottom: 20 },
      ),
    ).toBe(true);
  });

  test('(a) a line whose end boxes are both off screen but whose vertical segment crosses it is drawn', () => {
    const line = {
      id: 'a',
      points: [p(196, 40), p(1500, 40), p(1500, 2040), p(196, 2040)],
    };
    // Screen x 1200~2200, y 800~1400.
    const tiles = screenTiles({ x: -1200, y: -800, zoom: 1 }, W, H);
    expect(visibleLines([line], tiles)).toEqual(['a']);
    // The two end boxes' rectangle alone would miss it.
    expect(
      overlaps(
        { left: 0, top: 0, right: 196, bottom: 2100 },
        tileBounds(tiles),
      ),
    ).toBe(false);
  });

  test('(b) a recursive loop is drawn while the screen starts right of its box', () => {
    const points = loop({ x: 0, y: 0, width: 196, height: 80 });
    for (const x of [0, -200, -230]) {
      const tiles = screenTiles({ x, y: 0, zoom: 1 }, W, H);
      expect(visibleLines([{ id: 'r', points }], tiles)).toEqual(['r']);
    }
  });

  test('(c) a line to a box far away is drawn while its near end is on screen', () => {
    const routes = routeLines(
      new Map([
        ['a', { x: 100, y: 100, width: 196, height: 80 }],
        ['c', { x: 50000, y: 50000, width: 196, height: 80 }],
        ['d', { x: -40000, y: 100, width: 196, height: 80 }],
      ]),
      [
        { id: 'ac', start: { rect: 'a' }, end: { rect: 'c' } },
        { id: 'da', start: { rect: 'd' }, end: { rect: 'a' } },
      ],
    );
    const lines = [...routes].map(([id, points]) => ({ id, points }));
    const tiles = screenTiles({ x: 0, y: 0, zoom: 1 }, W, H);
    expect(visibleLines(lines, tiles)).toEqual(['ac', 'da']);
  });

  test('a line away from every tile of the screen is not drawn', () => {
    const tiles = screenTiles({ x: 0, y: 0, zoom: 1 }, W, H);
    const line = { id: 'far', points: [p(3000, 3000), p(3500, 3000)] };
    expect(visibleLines([line], tiles)).toEqual([]);
    // Just within the grown rectangle of the tiles' edge (1024 + 40).
    const near = { id: 'near', points: [p(1064, 0), p(1500, 0)] };
    expect(visibleLines([near], tiles)).toEqual(['near']);
  });
});
