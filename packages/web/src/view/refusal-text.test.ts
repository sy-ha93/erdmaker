import { createEditor } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { example, under } from '../testing/example';
import { refusalText } from './refusal-text';

/** What the core says to `command` on the example. */
async function refusal(command: unknown): Promise<string> {
  const { model } = await loadModel(
    createMemoryFileSystem(under('shop', example())),
    'shop',
  );
  const result = createEditor(model).execute(command);
  if (result.ok) throw new Error(`taken: ${JSON.stringify(command)}`);
  return result.message;
}

describe('거부의 이유를 한국어로', () => {
  test.each([
    [{ type: 'entity.delete', id: 'nope' }, '없는 엔터티입니다: "nope"'],
    [
      { type: 'attribute.delete', entity: 'order', id: 'nope' },
      '엔터티 "order"에 없는 속성입니다: "nope"',
    ],
    [
      { type: 'entity.create', id: 'order', name: '주문' },
      '이미 있는 엔터티 ID입니다: "order"',
    ],
    [
      { type: 'entity.create', id: 'con', name: '콘' },
      '쓸 수 없는 엔터티 ID입니다: "con". Windows가 파일 이름으로 쓰지 못하는 이름입니다',
    ],
    [
      {
        type: 'batch',
        commands: [
          { type: 'entity.update', id: 'order', set: { name: '주문서' } },
          { type: 'entity.delete', id: 'nope' },
        ],
      },
      '없는 엔터티입니다: "nope" (명령 2)',
    ],
  ])('%j', async (command, text) => {
    expect(refusalText(await refusal(command))).toBe(text);
  });

  test.each([
    { type: 'entity.update', id: 'order', set: { scope: 'logical' } },
    {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { type: { base: 'string', length: 1 } },
    },
    {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'order',
      child: 'order',
    },
    { type: 'entity.update', id: 'order', set: { name: '' } },
    { type: 'word.delete', id: 'nope' },
    { type: 'nope' },
  ])('no English sentence is left: %j', async (command) => {
    const message = await refusal(command);
    const text = refusalText(message);
    expect(text).not.toBe(message);
    expect(text).toMatch(/[가-힣]/);
    expect(text).not.toMatch(/\b(does|is|cannot|already|needs|unknown)\b/);
  });

  test('a changeset that no longer fits', () => {
    expect(
      refusalText(
        'Changeset c1 was made when the key "order.pk" had other attributes: applying it would undo that change',
      ),
    ).toContain('"order.pk"');
  });

  test('what no rule knows, and what is Korean already, is given as it is', () => {
    for (const text of ['a wording of tomorrow', '쓸 수 없습니다']) {
      expect(refusalText(text)).toBe(text);
    }
  });
});
