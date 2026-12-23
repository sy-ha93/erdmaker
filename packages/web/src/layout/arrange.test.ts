import { importDdl, validateModel, createEditor } from '@erdmaker/core';
import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, test } from 'vitest';
import {
  SYNTHETIC_SEED,
  syntheticDdl,
  syntheticSchema,
} from '../../../core/src/testing/ddl-import/synthetic';
import { ALL_TAB } from '../state/tabs';
import { arrangeCommand } from '../ui/AutoLayout';
import { buildView } from '../view/view';
import { arrange, type Progress } from './arrange';
import { GROUP_SIZE, groupBoxes } from './cluster';
import { layoutGraph, type Graph, type Places } from './graph';
import { packPieces, PIECE_GAP } from './pack';

const box = (id: string, width = 200, height = 100) => ({ id, width, height });
const overlaps = (graph: Graph, places: Places): string[] => {
  const found: string[] = [];
  for (const [k, a] of graph.boxes.entries()) {
    for (const b of graph.boxes.slice(k + 1)) {
      const [p, q] = [places[a.id]!, places[b.id]!];
      if (
        p.x < q.x + b.width &&
        q.x < p.x + a.width &&
        p.y < q.y + b.height &&
        q.y < p.y + a.height
      ) {
        found.push(`${a.id} ${b.id}`);
      }
    }
  }
  return found;
};

function big(tables: number) {
  const { model } = importDdl(
    syntheticDdl(syntheticSchema(SYNTHETIC_SEED, tables), 'postgresql'),
    'postgresql',
    { modelId: 'big', modelName: 'big', subjectAreas: false },
  );
  return model!;
}

describe('groupBoxes', () => {
  const links = (pairs: string[]) =>
    pairs.map((pair) => ({ from: pair[0]!, to: pair[1]! }));

  test('two knots tied by one line are two groups; an untied box is alone', () => {
    const graph: Graph = {
      boxes: [...'fedcbax'].map((id) => box(id)),
      links: links(['ab', 'bc', 'ca', 'de', 'ef', 'fd', 'cd']),
    };
    const { tied, alone } = groupBoxes(graph, 3);
    expect(tied.map((ids) => [...ids].sort().join(''))).toEqual(['abc', 'def']);
    expect(alone).toEqual(['x']);
  });

  test('no group is larger than its size, and every box is in one', () => {
    const graph = layoutGraph(big(363), ALL_TAB);
    const { tied, alone } = groupBoxes(graph);
    expect(Math.max(...tied.map((ids) => ids.length))).toBeLessThanOrEqual(
      GROUP_SIZE,
    );
    expect([...tied.flat(), ...alone].sort()).toEqual(
      graph.boxes.map(({ id }) => id).sort(),
    );
  });
});

test('packPieces: nothing overlaps or comes nearer than the gap, tied pieces are neighbours', () => {
  const ties = [new Map([[3, 5]]), new Map(), new Map(), new Map([[0, 5]])];
  const rects = packPieces(
    [400, 300, 300, 200].map((width, k) => ({
      width,
      height: 200,
      ties: ties[k]!,
    })),
  );
  for (const [k, a] of rects.entries()) {
    for (const b of rects.slice(k + 1)) {
      const apart = Math.max(
        a.x - b.x - b.width,
        b.x - a.x - a.width,
        a.y - b.y - b.height,
        b.y - a.y - a.height,
      );
      expect(apart).toBeGreaterThanOrEqual(PIECE_GAP);
    }
  }
  const [first, , , tied] = rects;
  expect(
    Math.min(
      Math.abs(first!.x + first!.width + PIECE_GAP - tied!.x),
      Math.abs(tied!.x + tied!.width + PIECE_GAP - first!.x),
      Math.abs(first!.y + first!.height + PIECE_GAP - tied!.y),
      Math.abs(tied!.y + tied!.height + PIECE_GAP - first!.y),
    ),
  ).toBe(0);
});

describe('arrange', () => {
  test('363 tables: nothing overlaps, the same twice, the progress ends full, and lines are short', async () => {
    const model = big(363);
    const graph = layoutGraph(model, ALL_TAB);
    const steps: Progress[] = [];
    const places = await arrange(graph, new ELK(), (step) => steps.push(step));
    expect(Object.keys(places)).toHaveLength(363);
    expect(overlaps(graph, places)).toEqual([]);
    expect(steps[0]!.done).toBe(0);
    expect(steps.at(-1)!.done).toBe(steps.at(-1)!.total);
    expect(await arrange(graph, new ELK())).toEqual(places);

    const lengths = graph.links
      .map(({ from, to }) =>
        Math.hypot(
          places[from]!.x - places[to]!.x,
          places[from]!.y - places[to]!.y,
        ),
      )
      .sort((a, b) => a - b);
    // One ELK drawing of the whole gives about 2,500.
    expect(lengths[Math.floor(lengths.length / 2)]).toBeLessThan(800);

    const editor = createEditor(model);
    const result = editor.execute(arrangeCommand(model, ALL_TAB, places));
    expect(result.ok).toBe(true);
    expect(validateModel(editor.model)).toEqual(validateModel(model));
    const view = buildView(editor.model, {
      tab: ALL_TAB,
      names: 'physical',
      level: 'attribute',
      filter: undefined,
    });
    const drawn = {
      boxes: view.nodes.filter((node) => node.kind === 'entity'),
      links: [],
    };
    expect(overlaps(drawn, places)).toEqual([]);
  }, 30_000);

  test('only untied boxes go in rows; one box and none are fine', async () => {
    const boxes = Array.from({ length: 9 }, (_, k) => box(`b${k}`));
    const places = await arrange({ boxes, links: [] }, new ELK());
    expect(overlaps({ boxes, links: [] }, places)).toEqual([]);
    expect(new Set(Object.values(places).map((p) => p.y)).size).toBe(3);
    expect(await arrange({ boxes: [box('a')], links: [] }, new ELK())).toEqual({
      a: { x: 40, y: 40 },
    });
    expect(await arrange({ boxes: [], links: [] }, new ELK())).toEqual({});
  });
});
