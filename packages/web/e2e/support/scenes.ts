/**
 * The three small scenes of appendix E.7 as model files (path → text), for
 * structure check (마): a line whose ends are both off screen. Each has one
 * subject area `s` with a layout, and an entity `camera` with no line:
 * revealing it by the address (`#/m/./s/table/camera`, zoom 1) puts the
 * screen where the scene needs it. `width` and `height` are the canvas's.
 */

interface Box {
  id: string;
  x: number;
  y: number;
}

interface Line {
  id: string;
  parent: string;
  child: string;
  parentSide?: 'top' | 'right' | 'bottom' | 'left';
  childSide?: 'top' | 'right' | 'bottom' | 'left';
  waypoints?: { x: number; y: number }[];
}

const text = (...rows: string[]) => `${rows.join('\n')}\n`;

/** The width the scenes' layouts give their boxes. */
const WIDTH = 196;

function sceneFiles(boxes: Box[], lines: Line[]): Record<string, string> {
  const files: Record<string, string> = {
    'model.yaml': text('formatVersion: "0.1"', 'id: scene', 'name: scene'),
    'subject-areas/s.yaml': text(
      'id: s',
      'name: 장면',
      'entities:',
      ...boxes.map((box) => `  - ${box.id}`),
    ),
  };
  for (const box of boxes) {
    const migrated = lines.filter((line) => line.child === box.id);
    files[`entities/${box.id}.yaml`] = text(
      `id: ${box.id}`,
      `name: ${box.id}`,
      'attributes:',
      `  - id: ${box.id}_no`,
      `    name: ${box.id} 번호`,
      '    type:',
      '      base: integer',
      '    nullable: false',
      ...migrated.flatMap((line) => [
        `  - id: ${line.id}_no`,
        `    name: ${line.id} 번호`,
        '    type:',
        '      base: integer',
        '    migratedFrom:',
        `      - relationship: ${line.id}`,
        `        attribute: ${line.parent}_no`,
        '    rolenamed: true',
      ]),
      'keys:',
      '  - id: pk',
      '    kind: primary',
      '    attributes:',
      `      - ${box.id}_no`,
    );
  }
  for (const line of lines) {
    files[`relationships/${line.id}.yaml`] = text(
      `id: ${line.id}`,
      'kind: non-identifying',
      `parent: ${line.parent}`,
      `child: ${line.child}`,
      'cardinality:',
      '  parent: zero-or-one',
    );
  }
  const edges: Record<string, unknown> = {};
  for (const line of lines) {
    const { parentSide, childSide, waypoints } = line;
    if (parentSide !== undefined || waypoints !== undefined) {
      edges[line.id] = { parentSide, childSide, waypoints };
    }
  }
  files['layouts/s.json'] = `${JSON.stringify(
    {
      formatVersion: '0.1',
      subjectArea: 's',
      nodes: Object.fromEntries(
        boxes.map((box) => [box.id, { x: box.x, y: box.y, width: WIDTH }]),
      ),
      edges,
    },
    null,
    2,
  )}\n`;
  return files;
}

/** A camera box whose center is `(cx, cy)`; its height is a guess, so `cy` is near. */
const camera = (cx: number, cy: number): Box => ({
  id: 'camera',
  x: Math.round(cx - WIDTH / 2),
  y: Math.round(cy - 40),
});

/**
 * (a) A at `(0, 0)` and B at `(0, 2000)`, the line out of A's right side
 * to x 1500, down, and back into B's right side. The screen's left edge is
 * at x 1200 and it is about y 1100 high: only the line's down stretch is
 * on it.
 */
export const turnOnly = (width: number) =>
  sceneFiles(
    [
      { id: 'a', x: 0, y: 0 },
      { id: 'b', x: 0, y: 2000 },
      camera(1200 + width / 2, 1100),
    ],
    [
      {
        id: 'a_b',
        parent: 'a',
        child: 'b',
        parentSide: 'right',
        childSide: 'right',
        waypoints: [
          { x: 1500, y: 40 },
          { x: 1500, y: 2040 },
        ],
      },
    ],
  );

/**
 * (b) R at `(0, 0)` with a recursive loop, which runs 32 out of the right
 * side (to x 228). The screen's left edge is at x 212: the box is just off
 * it, the loop on it.
 */
export const loopOnly = (width: number) =>
  sceneFiles(
    [{ id: 'r', x: 0, y: 0 }, camera(212 + width / 2, 60)],
    [{ id: 'r_r', parent: 'r', child: 'r' }],
  );

/**
 * (c) A in the middle of the screen, C at `(50000, 50000)` and D at
 * `(-40000, 100)`: lines from A to a far end.
 */
export const farEnd = () =>
  sceneFiles(
    [
      { id: 'a', x: 0, y: 0 },
      { id: 'c', x: 50_000, y: 50_000 },
      { id: 'd', x: -40_000, y: 100 },
      camera(98, 300),
    ],
    [
      { id: 'a_c', parent: 'a', child: 'c' },
      { id: 'd_a', parent: 'd', child: 'a' },
    ],
  );
