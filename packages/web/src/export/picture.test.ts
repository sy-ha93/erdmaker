import { expect, test } from 'vitest';
import { pngScale, printPage } from './picture';

const sizeOf = (width: number, height: number) => {
  const page = printPage({ text: '<svg/>', width, height }, 't');
  return [
    /@page\{size:(\d+)px (\d+)px/.exec(page)!.slice(1).map(Number),
    /svg\{display:block;width:(\d+)px;height:(\d+)px/
      .exec(page)!
      .slice(1)
      .map(Number),
  ];
};

test('a page is the size of its picture, the longest side within what a PDF takes', () => {
  expect(sizeOf(800, 600)).toEqual([
    [800, 600],
    [800, 599],
  ]);
  expect(sizeOf(38_400, 1_000)[0]).toEqual([19_200, 500]);
});

test('a drawing thousands of times wider than high still has a page to stand on', () => {
  expect(sizeOf(3_000_240, 106)).toEqual([
    [19_200, 96],
    [19_200, 95],
  ]);
  expect(pngScale({ width: 3_000_240, height: 106 })).toBeGreaterThan(0);
});
