import { render, screen } from '@testing-library/react';
import { ReactFlowProvider, type NodeProps } from '@xyflow/react';
import { describe, expect, test } from 'vitest';
import type { Names } from '../../state/memory';
import { symbolShape } from '../../view/subtype';
import type { ViewNode } from '../../view/view';
import { SubtypeNode, type CanvasNode } from './nodes';

/** A subtype symbol whose discriminator label reads `title`. */
function drawSubtype(title: string, names: Names) {
  const node: ViewNode = {
    id: 'subtype:customer_type',
    kind: 'subtype',
    x: 0,
    y: 0,
    width: 120,
    height: 40,
    title,
    rows: [],
    symbol: symbolShape({ x: 14, y: 14 }, 'complete', 'exclusive'),
  };
  const props = { data: { node, names } } as unknown as NodeProps<CanvasNode>;
  render(
    <ReactFlowProvider>
      <SubtypeNode {...props} />
    </ReactFlowProvider>,
  );
  return screen.getByTestId('subtype-customer_type').querySelector('text')!;
}

describe('FR-13 서브타입 기호의 구분자 글', () => {
  test('the physical name of the discriminator is in the fixed-width font', () => {
    const label = drawSubtype('CUST_TYPE_CD', 'physical');
    expect(label.textContent).toBe('CUST_TYPE_CD');
    expect(label.classList.contains('mono')).toBe(true);
  });

  test('the logical name is not', () => {
    const label = drawSubtype('고객유형코드', 'logical');
    expect(label.textContent).toBe('고객유형코드');
    expect(label.classList.contains('mono')).toBe(false);
  });
});
