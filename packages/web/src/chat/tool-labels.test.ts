import { expect, test } from 'vitest';
import { toolLabel } from './tool-labels';

test('a call of any shape has a label', () => {
  expect(toolLabel('create_relationship', { parent: 'a', child: 'b' })).toBe(
    '관계 만들기: a → b',
  );
  expect(
    toolLabel('create_relationship', { parent: Object.create(null) }),
  ).toBe('관계 만들기: ? → ?');
  expect(toolLabel('toString', {})).toBe('toString');
  expect(toolLabel('get_entity', null)).toBe('엔터티 보기');
});
