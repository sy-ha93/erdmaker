import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { ArrangeRunner } from '../layout/run';
import { change, openApp, renderWith, tearDownApps } from '../testing/app';
import { AutoLayout } from './AutoLayout';

afterEach(tearDownApps);

const button = () => screen.getByTestId('auto-layout');
const salesLayout = (h: Awaited<ReturnType<typeof openApp>>) =>
  h.store
    .getState()
    .loaded!.model.layouts.find((item) => item.data.subjectArea === 'sales')!
    .data;
const inRow: ArrangeRunner = ({ boxes }) =>
  Promise.resolve(
    Object.fromEntries(boxes.map(({ id }, k) => [id, { x: k * 400, y: 0 }])),
  );

/** The example at the sales tab. */
async function atSales(options?: Parameters<typeof openApp>[1]) {
  const h = await openApp(undefined, options);
  change(() => h.store.getState().openTab('sales'));
  return h;
}

describe('자동 배치 (F12)', () => {
  test('one command places the whole tab, drops the old waypoints and asks to fit; one undo brings all back', async () => {
    const h = await atSales();
    const before = salesLayout(h);
    const fits = h.store.getState().fitRequest;
    renderWith(h, <AutoLayout run={inRow} />);
    fireEvent.click(button());
    await waitFor(() => expect(h.store.getState().fitRequest).toBe(fits + 1));
    const after = salesLayout(h);
    expect(Object.values(after.nodes).every((node) => node.y === 0)).toBe(true);
    expect(after.edges).toBeUndefined();
    expect(button().textContent).toBe('자동 배치');
    await h.store.getState().undo();
    expect(salesLayout(h)).toEqual(before);
    expect(h.store.getState().edit.canUndo).toBe(false);
  });

  test('the button counts, and a press stops it: nothing changes', async () => {
    const h = await atSales();
    const before = salesLayout(h);
    const waits: ArrangeRunner = (_, onProgress, signal) =>
      new Promise((resolve) => {
        onProgress({ done: 1, total: 4 });
        signal.addEventListener('abort', () => resolve(null));
      });
    renderWith(h, <AutoLayout run={waits} />);
    fireEvent.click(button());
    await waitFor(() => expect(button().textContent).toBe('멈추기 25%'));
    fireEvent.click(button());
    await waitFor(() => expect(button().textContent).toBe('자동 배치'));
    expect(salesLayout(h)).toBe(before);
  });

  test('a failure is a toast', async () => {
    const h = await atSales();
    renderWith(
      h,
      <AutoLayout run={() => Promise.reject(new Error('no worker'))} />,
    );
    fireEvent.click(button());
    await waitFor(() =>
      expect(h.store.getState().toast?.message).toContain(
        '배치하지 못했습니다: no worker',
      ),
    );
  });

  test('the write permission is asked before arranging; refused, nothing is arranged', async () => {
    const h = await atSales({ writeAccess: 'prompt', writeAnswer: 'prompt' });
    let ran = false;
    renderWith(
      h,
      <AutoLayout
        run={(...args) => {
          ran = true;
          return inRow(...args);
        }}
      />,
    );
    fireEvent.click(button());
    await waitFor(() =>
      expect(h.store.getState().notices.map((n) => n.kind)).toContain(
        'permission',
      ),
    );
    await waitFor(() => expect(button().textContent).toBe('자동 배치'));
    expect(ran).toBe(false);
  });

  test('a box that grew meanwhile is arranged again at its new size', async () => {
    const h = await atSales();
    const heights: number[] = [];
    const growing: ArrangeRunner = async (graph, onProgress, signal) => {
      heights.push(graph.boxes.find(({ id }) => id === 'order')!.height);
      if (heights.length === 1) {
        await h.store.getState().execute({
          type: 'attribute.create',
          entity: 'order',
          name: '추가',
        });
      }
      return inRow(graph, onProgress, signal);
    };
    renderWith(h, <AutoLayout run={growing} />);
    fireEvent.click(button());
    await waitFor(() =>
      expect(
        Object.values(salesLayout(h).nodes).every(({ y }) => y === 0),
      ).toBe(true),
    );
    expect(heights).toHaveLength(2);
    expect(heights[1]).toBeGreaterThan(heights[0]!);
  });

  test('another model opened meanwhile gets nothing', async () => {
    const h = await atSales();
    const before = salesLayout(h);
    let finish = () => undefined as void;
    const late: ArrangeRunner = (graph, onProgress, signal) =>
      new Promise((resolve) => {
        finish = () => void inRow(graph, onProgress, signal).then(resolve);
      });
    renderWith(h, <AutoLayout run={late} />);
    fireEvent.click(button());
    await waitFor(() => expect(button().textContent).toBe('멈추기 0%'));
    change(() => {
      const { generation } = h.store.getState();
      h.store.setState({
        generation: { ...generation, model: generation.model + 1 },
      });
    });
    finish();
    await waitFor(() => expect(button().textContent).toBe('자동 배치'));
    expect(salesLayout(h)).toBe(before);
  });
});
