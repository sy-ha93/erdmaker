import { describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import type {
  LayoutData,
  Model,
  ModelItem,
  ReadonlyModel,
} from '../model/types.js';
import {
  adapterFiles,
  areaItem,
  cachedExampleFiles,
  deepFreeze,
  entityItem,
  exampleModel,
  handModel,
  snapshotOf,
  succeeded,
} from '../testing/editing.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import { listReservedFiles } from './paths.js';
import { writeChanges } from './write-changes.js';

/** F10 FR-01, FR-02, appendix A and B: `layout.placeNodes` and `layout.update`. */

const BROKEN = 'The command would break the model: ';

/** The data of the layout at `file`, or `undefined` when the model has none there. */
function layoutAt(
  model: ReadonlyModel,
  file: string,
): Readonly<LayoutData> | undefined {
  return model.layouts.find((item) => item.file === file)?.data as
    Readonly<LayoutData> | undefined;
}

/** The files of the layouts of `model`, in model order. */
const layoutFiles = (model: ReadonlyModel): string[] =>
  model.layouts.map((item) => item.file);

/** The example, loaded fresh and frozen all the way down, with a plain copy of it. */
async function frozenExample(): Promise<{ model: Model; before: Model }> {
  const model = deepFreeze(await exampleModel());
  return { model, before: snapshotOf(model) };
}

/** A layout item made by hand. */
const layoutItem = (
  file: string,
  data: Record<string, unknown>,
): ModelItem<LayoutData> => ({
  file,
  data: { formatVersion: '0.1', nodes: {}, ...data } as LayoutData,
});

/** The example, saved to a recording adapter, with an editor of it. */
async function savedExample(options?: { reservedFiles?: string[] }) {
  const fs = recordingFileSystem(cachedExampleFiles());
  const start = (await loadModel(fs, '')).model;
  return { fs, start, editor: createEditor(start, options) };
}

const placeAddress = {
  type: 'layout.placeNodes',
  subjectArea: 'party',
  nodes: { address: { x: 400, y: 60 } },
};

describe('layout.placeNodes', () => {
  test('AC-05: sales order to (400, 60) keeps its width; only layouts/sales.json is written', async () => {
    const { fs, start, editor } = await savedExample();
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'sales',
        nodes: { order: { x: 400, y: 60 } },
      }),
    );
    expect(result.id).toBeUndefined();
    const before = layoutAt(start, 'layouts/sales.json')!;
    const after = layoutAt(result.model, 'layouts/sales.json')!;
    expect(after.nodes.order).toEqual({ x: 400, y: 60, width: 240 });
    expect(after.nodes.product).toEqual({
      x: 720,
      y: 320,
      color: '#eef3ff',
    });
    expect(after.edges).toEqual(before.edges);
    expect(after.display).toEqual(before.display);
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/sales.json'],
      removed: [],
    });
    expect(await fs.readText('layouts/sales.json')).toContain(
      '"order": { "x": 400, "y": 60, "width": 240 }',
    );
  });

  test('a node the layout has not is added as { x, y }; width, height and color of others stay', async () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a'), entityItem('b')],
        layouts: [
          layoutItem('layouts/_model.json', {
            nodes: { a: { x: 1, y: 2, width: 3, height: 4, color: '#abcdef' } },
          }),
        ],
      }),
    );
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        nodes: { a: { x: 10, y: -20 }, b: { x: 5, y: 6 } },
      }),
    );
    expect(layoutAt(result.model, 'layouts/_model.json')!.nodes).toEqual({
      a: { x: 10, y: -20, width: 3, height: 4, color: '#abcdef' },
      b: { x: 5, y: 6 },
    });
  });

  test('AC-05: party has no layout: a new item layouts/party.json, written as appendix A.4', async () => {
    const { fs, start, editor } = await savedExample();
    const result = succeeded(editor.execute(placeAddress));
    expect(layoutFiles(result.model)).toEqual([
      'layouts/catalog.json',
      'layouts/sales.json',
      'layouts/party.json',
    ]);
    expect(layoutAt(result.model, 'layouts/party.json')).toEqual({
      formatVersion: '0.1',
      subjectArea: 'party',
      nodes: { address: { x: 400, y: 60 } },
    });
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/party.json'],
      removed: [],
    });
    expect(await fs.readText('layouts/party.json')).toBe(
      '{\n  "formatVersion": "0.1",\n  "subjectArea": "party",\n  "nodes": {\n    "address": { "x": 400, "y": 60 }\n  }\n}\n',
    );
  });

  test('AC-05: no subjectArea is the whole model: layouts/_model.json, with no subjectArea', async () => {
    const { fs, start, editor } = await savedExample();
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        nodes: { order: { x: 0, y: 0 }, tag: { x: 340, y: 0 } },
      }),
    );
    expect(layoutAt(result.model, 'layouts/_model.json')).toEqual({
      formatVersion: '0.1',
      nodes: { order: { x: 0, y: 0 }, tag: { x: 340, y: 0 } },
    });
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/_model.json'],
      removed: [],
    });
  });

  test('F12: resetEdges drops the sides and waypoints, and undo brings them back', async () => {
    const { fs, start, editor } = await savedExample();
    const was = layoutAt(start, 'layouts/sales.json')!;
    expect(was.edges).toBeDefined();
    const command = {
      type: 'layout.placeNodes',
      subjectArea: 'sales',
      nodes: { order: { x: 380, y: 40 } },
      resetEdges: true,
    };
    const result = succeeded(editor.execute(command));
    const now = layoutAt(result.model, 'layouts/sales.json')!;
    expect(Object.hasOwn(now, 'edges')).toBe(false);
    expect(now.nodes).toEqual(was.nodes);
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/sales.json'],
      removed: [],
    });
    // Nothing left to drop: no change.
    expect(succeeded(editor.execute(command)).model).toBe(result.model);
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
  });

  test('the same places again change nothing: the model is the very same object', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'sales',
        nodes: { order: { x: 380, y: 40 }, customer: { x: 40, y: 40 } },
      }),
    );
    expect(result.model).toBe(model);
    expect(editor.canUndo).toBe(false);
  });

  test('0 to -0 and back is a change: the bytes differ, and save, undo and redo give them back', async () => {
    const { fs, start, editor } = await savedExample();
    const startFiles = await adapterFiles(fs);
    const place = (x: number, y: number) =>
      succeeded(
        editor.execute({
          type: 'layout.placeNodes',
          subjectArea: 'sales',
          nodes: { order: { x, y } },
        }),
      );
    place(0, 0);
    await writeChanges(fs, start, editor.model);
    const zero = editor.model;
    const zeroFiles = await adapterFiles(fs);
    expect(zeroFiles.get('layouts/sales.json')).toContain(
      '"order": { "x": 0, "y": 0, "width": 240 }',
    );

    const negative = place(-0, 0);
    expect(negative.model).not.toBe(zero);
    expect(
      Object.is(
        layoutAt(negative.model, 'layouts/sales.json')!.nodes.order!.x,
        -0,
      ),
    ).toBe(true);
    expect(await writeChanges(fs, zero, editor.model)).toEqual({
      written: ['layouts/sales.json'],
      removed: [],
    });
    const negativeFiles = await adapterFiles(fs);
    expect(negativeFiles.get('layouts/sales.json')).toContain(
      '"order": { "x": -0, "y": 0, "width": 240 }',
    );

    // -0 to 0 is a change too.
    const back = place(0, 0);
    expect(back.model).not.toBe(negative.model);
    await writeChanges(fs, negative.model, editor.model);
    expect(await adapterFiles(fs)).toEqual(zeroFiles);

    // Undo the way back, then the -0, then the 0: the bytes of each step return.
    succeeded(editor.undo());
    expect(editor.model).toBe(negative.model);
    await writeChanges(fs, back.model, editor.model);
    expect(await adapterFiles(fs)).toEqual(negativeFiles);
    succeeded(editor.undo());
    expect(editor.model).toBe(zero);
    await writeChanges(fs, negative.model, editor.model);
    expect(await adapterFiles(fs)).toEqual(zeroFiles);
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
    await writeChanges(fs, zero, editor.model);
    expect(await adapterFiles(fs)).toEqual(startFiles);
    succeeded(editor.redo());
    succeeded(editor.redo());
    expect(editor.model).toBe(negative.model);
    await writeChanges(fs, start, editor.model);
    expect(await adapterFiles(fs)).toEqual(negativeFiles);
    // The same -0 again is no change.
    expect(place(-0, 0).model).toBe(negative.model);
  });

  test('R4: the frozen start model stays as it was, and its node objects are not reused', async () => {
    const { model, before } = await frozenExample();
    const editor = createEditor(model);
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'sales',
        nodes: { order: { x: 1, y: 2 } },
      }),
    );
    expect(snapshotOf(model)).toEqual(before);
    const was = layoutAt(model, 'layouts/sales.json')!;
    const now = layoutAt(result.model, 'layouts/sales.json')!;
    expect(now.nodes.order).not.toBe(was.nodes.order);
    expect(now.nodes).not.toBe(was.nodes);
    // The other nodes are shared: nothing changed them.
    expect(now.nodes.customer).toBe(was.nodes.customer);
  });
});

describe('layout.update', () => {
  test('AC-06: sales names physical: display { level: attribute, names: physical }, nodes and edges the same', async () => {
    const { model, before } = await frozenExample();
    const editor = createEditor(model);
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'sales',
        set: { display: { names: 'physical' } },
      }),
    );
    const was = layoutAt(model, 'layouts/sales.json')!;
    const now = layoutAt(result.model, 'layouts/sales.json')!;
    expect(now.display).toEqual({ level: 'attribute', names: 'physical' });
    expect(now.nodes).toEqual(was.nodes);
    expect(now.edges).toEqual(was.edges);
    expect(snapshotOf(model)).toEqual(before);
  });

  test('AC-06: unset display.level and display.names takes the display key away', async () => {
    const editor = createEditor(await exampleModel());
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'sales',
        unset: ['display.level', 'display.names'],
      }),
    );
    const now = layoutAt(result.model, 'layouts/sales.json')!;
    expect(Object.hasOwn(now, 'display')).toBe(false);
  });

  test('unset first, then set: unset display with set names gives { names } alone', async () => {
    const editor = createEditor(await exampleModel());
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'sales',
        set: { display: { names: 'both' } },
        unset: ['display'],
      }),
    );
    expect(layoutAt(result.model, 'layouts/sales.json')!.display).toEqual({
      names: 'both',
    });
  });

  test('a display {} the command did not touch stays', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        layouts: [
          layoutItem('layouts/_model.json', {
            display: {},
            nodes: { a: { x: 0, y: 0 } },
          }),
        ],
      }),
    );
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        set: { display: { level: 'key' } },
      }),
    );
    expect(layoutAt(result.model, 'layouts/_model.json')!.display).toEqual({
      level: 'key',
    });
    const again = createEditor(
      handModel({
        entities: [entityItem('a')],
        layouts: [layoutItem('layouts/_model.json', { display: {} })],
      }),
    );
    const model = again.model;
    expect(
      succeeded(
        again.execute({ type: 'layout.update', unset: ['display.level'] }),
      ).model,
    ).toBe(model);
  });

  test('AC-06: party set display.level key makes a new layout with nodes {}', async () => {
    const { fs, start, editor } = await savedExample();
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'party',
        set: { display: { level: 'key' } },
      }),
    );
    expect(layoutAt(result.model, 'layouts/party.json')).toEqual({
      formatVersion: '0.1',
      subjectArea: 'party',
      display: { level: 'key' },
      nodes: {},
    });
    await writeChanges(fs, start, editor.model);
    expect(await fs.readText('layouts/party.json')).toBe(
      '{\n  "formatVersion": "0.1",\n  "subjectArea": "party",\n  "display": {\n    "level": "key"\n  },\n  "nodes": {}\n}\n',
    );
  });

  test('appendix A.4: placeNodes then update on party puts display before nodes', async () => {
    const { fs, start, editor } = await savedExample();
    succeeded(editor.execute(placeAddress));
    succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'party',
        set: { display: { level: 'key' } },
      }),
    );
    await writeChanges(fs, start, editor.model);
    expect(await fs.readText('layouts/party.json')).toBe(
      '{\n  "formatVersion": "0.1",\n  "subjectArea": "party",\n  "display": {\n    "level": "key"\n  },\n  "nodes": {\n    "address": { "x": 400, "y": 60 }\n  }\n}\n',
    );
  });

  test.each([
    ['unset only', { unset: ['display.level'] }],
    ['unset display', { unset: ['display'] }],
    ['an empty set.display', { set: { display: {} } }],
    ['an empty set', { set: {} }],
    ['nothing', {}],
  ])(
    'AC-06: party with %s changes nothing: no layout is made, the model is the same object',
    async (_name, fields) => {
      const { model } = await frozenExample();
      const editor = createEditor(model);
      const result = succeeded(
        editor.execute({
          type: 'layout.update',
          subjectArea: 'party',
          ...fields,
        }),
      );
      expect(result.model).toBe(model);
      expect(editor.canUndo).toBe(false);
    },
  );

  test('sales set to the values it has changes nothing: the same object', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'sales',
        set: { display: { level: 'attribute', names: 'logical' } },
        unset: [],
      }),
    );
    expect(result.model).toBe(model);
  });

  test('catalog has no display: unset only changes nothing', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    expect(
      succeeded(
        editor.execute({
          type: 'layout.update',
          subjectArea: 'catalog',
          unset: ['display.names'],
        }),
      ).model,
    ).toBe(model);
  });

  test('a hand-made NaN in a display is the same as itself: set to nothing new makes no step', () => {
    for (const display of [{ level: Number.NaN }, Number.NaN]) {
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a')],
          layouts: [layoutItem('layouts/_model.json', { display })],
        }),
      );
      const editor = createEditor(model);
      for (const command of [
        { type: 'layout.update', set: {} },
        { type: 'layout.update', unset: [] },
        { type: 'layout.update' },
      ]) {
        expect(succeeded(editor.execute(command)).model).toBe(model);
      }
      expect(editor.canUndo).toBe(false);
    }
    // A NaN beside a key the command does change still makes one step.
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        layouts: [
          layoutItem('layouts/_model.json', { display: { level: Number.NaN } }),
        ],
      }),
    );
    const result = succeeded(
      editor.execute({
        type: 'layout.update',
        set: { display: { names: 'physical' } },
      }),
    );
    expect(layoutAt(result.model, 'layouts/_model.json')!.display).toEqual({
      level: Number.NaN,
      names: 'physical',
    });
    expect(editor.canUndo).toBe(true);
  });

  test('metadata stays: formatVersion, subjectArea, nodes, edges and ext', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        subjectAreas: [areaItem('p', ['a'])],
        layouts: [
          layoutItem('layouts/p.json', {
            subjectArea: 'p',
            nodes: { a: { x: 1, y: 2, height: 9 } },
            ext: { tool: { v: 1 } },
          }),
        ],
      }),
    );
    const placed = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'p',
        nodes: { a: { x: 3, y: 4 } },
      }),
    );
    expect(layoutAt(placed.model, 'layouts/p.json')).toEqual({
      formatVersion: '0.1',
      subjectArea: 'p',
      nodes: { a: { x: 3, y: 4, height: 9 } },
      ext: { tool: { v: 1 } },
    });
    const updated = succeeded(
      editor.execute({
        type: 'layout.update',
        subjectArea: 'p',
        set: { display: { names: 'physical' } },
      }),
    );
    expect(layoutAt(updated.model, 'layouts/p.json')).toEqual({
      formatVersion: '0.1',
      subjectArea: 'p',
      display: { names: 'physical' },
      nodes: { a: { x: 3, y: 4, height: 9 } },
      ext: { tool: { v: 1 } },
    });
  });
});

describe('배치 명령의 거부 (appendix A.3)', () => {
  test.each([
    [
      'empty nodes',
      { type: 'layout.placeNodes', nodes: {} },
      '/nodes must NOT have fewer than 1 properties',
    ],
    [
      'a node without y',
      { type: 'layout.placeNodes', nodes: { order: { x: 1 } } },
      "/nodes/order must have required property 'y'",
    ],
    [
      'a coordinate that is not an integer',
      { type: 'layout.placeNodes', nodes: { order: { x: 1.5, y: 0 } } },
      '/nodes/order/x must be integer',
    ],
    [
      'a node with width',
      {
        type: 'layout.placeNodes',
        nodes: { order: { x: 1, y: 0, width: 3 } },
      },
      '/nodes/order must NOT have additional properties',
    ],
    [
      'a node key that is not an id',
      { type: 'layout.placeNodes', nodes: { Order: { x: 1, y: 0 } } },
      '/nodes must match pattern "^[a-z0-9][a-z0-9_-]{0,62}$"',
    ],
    [
      'names out of the enum',
      {
        type: 'layout.update',
        set: { display: { names: 'nope' } },
      },
      '/set/display/names must be equal to one of the allowed values',
    ],
    [
      'level out of the enum',
      { type: 'layout.update', set: { display: { level: 'all' } } },
      '/set/display/level must be equal to one of the allowed values',
    ],
    [
      'a display key the format has not',
      { type: 'layout.update', set: { display: { zoom: 1 } } },
      '/set/display must NOT have additional properties',
    ],
    [
      'set.nodes',
      { type: 'layout.update', set: { nodes: {} } },
      '/set must NOT have additional properties',
    ],
    [
      'an unset name not in the list',
      { type: 'layout.update', unset: ['nodes'] },
      '/unset/0 must be equal to one of the allowed values',
    ],
    [
      'an unset name twice',
      { type: 'layout.update', unset: ['display', 'display'] },
      '/unset must NOT have duplicate items',
    ],
  ])('invalid-command: %s', async (_name, command, message) => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    const result = editor.execute(command);
    expect(result).toMatchObject({ ok: false, code: 'invalid-command' });
    expect(!result.ok && result.message).toContain(message);
    expect(editor.model).toBe(model);
  });

  test('AC-05: a subject area that does not exist is not-found', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    for (const command of [
      { ...placeAddress, subjectArea: 'nope' },
      {
        type: 'layout.update',
        subjectArea: 'nope',
        set: { display: { level: 'key' } },
      },
      { type: 'layout.update', subjectArea: 'nope' },
    ]) {
      expect(editor.execute(command)).toEqual({
        ok: false,
        code: 'not-found',
        message: 'subject area "nope" does not exist',
        issues: [],
      });
    }
    expect(editor.model).toBe(model);
  });

  test('a subject area twice is ambiguous-target, before its layouts are looked at', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        subjectAreas: [
          areaItem('p', ['a']),
          { ...areaItem('p', ['a']), file: 'subject-areas/p2.yaml' },
        ],
        layouts: [
          layoutItem('layouts/p.json', { subjectArea: 'p' }),
          layoutItem('layouts/p2.json', { subjectArea: 'p' }),
        ],
      }),
    );
    expect(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'p',
        nodes: { a: { x: 0, y: 0 } },
      }),
    ).toMatchObject({
      ok: false,
      code: 'ambiguous-target',
      message: 'subject area "p" is not unique in the model',
    });
  });

  test('AC-05: two layouts of one subject area are ambiguous-target', async () => {
    const model = await exampleModel();
    model.layouts.push({
      file: 'layouts/sales_copy.json',
      data: { formatVersion: '0.1', subjectArea: 'sales', nodes: {} },
    });
    const editor = createEditor(deepFreeze(model));
    for (const command of [
      {
        type: 'layout.placeNodes',
        subjectArea: 'sales',
        nodes: { order: { x: 0, y: 0 } },
      },
      { type: 'layout.update', subjectArea: 'sales', unset: ['display'] },
    ]) {
      expect(editor.execute(command)).toEqual({
        ok: false,
        code: 'ambiguous-target',
        message: 'layout of subject area "sales" is not unique in the model',
        issues: [],
      });
    }
  });

  test('two layouts of the whole model are ambiguous-target', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        layouts: [
          layoutItem('layouts/_model.json', {}),
          layoutItem('layouts/all.json', {}),
        ],
      }),
    );
    expect(
      editor.execute({ type: 'layout.update', unset: ['display'] }),
    ).toMatchObject({
      ok: false,
      code: 'ambiguous-target',
      message: 'layout of the whole model is not unique in the model',
    });
  });

  test('a layout whose nodes are not an object cannot take placeNodes: validation, the model the very same', () => {
    for (const nodes of [[], 'x', null]) {
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a')],
          layouts: [
            {
              file: 'layouts/_model.json',
              data: { formatVersion: '0.1', nodes } as unknown as LayoutData,
            },
          ],
        }),
      );
      const editor = createEditor(model);
      expect(
        editor.execute({
          type: 'layout.placeNodes',
          nodes: { a: { x: 0, y: 0 } },
        }),
      ).toEqual({
        ok: false,
        code: 'validation',
        message:
          'layout layouts/_model.json cannot be edited: its nodes are not an object',
        issues: [],
      });
      expect(editor.model).toBe(model);
      // Its display can still be changed.
      expect(
        editor.execute({
          type: 'layout.update',
          set: { display: { level: 'key' } },
        }).ok,
      ).toBe(true);
    }
  });

  test('a layout whose display is not an object cannot take set.display; unset display still goes', () => {
    for (const display of [[], 'x', 3]) {
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a')],
          layouts: [
            {
              file: 'layouts/_model.json',
              data: {
                formatVersion: '0.1',
                display,
                nodes: {},
              } as unknown as LayoutData,
            },
          ],
        }),
      );
      const editor = createEditor(model);
      expect(
        editor.execute({
          type: 'layout.update',
          set: { display: { level: 'key' } },
        }),
      ).toEqual({
        ok: false,
        code: 'validation',
        message:
          'layout layouts/_model.json cannot be edited: its display is not an object',
        issues: [],
      });
      expect(editor.model).toBe(model);
      const result = succeeded(
        editor.execute({ type: 'layout.update', unset: ['display'] }),
      );
      expect(
        Object.hasOwn(
          layoutAt(result.model, 'layouts/_model.json')!,
          'display',
        ),
      ).toBe(false);
      // placeNodes does not look at the display.
      expect(
        editor.execute({
          type: 'layout.placeNodes',
          nodes: { a: { x: 0, y: 0 } },
        }).ok,
      ).toBe(true);
    }
  });

  test('AC-05: a node of an entity not in the area is R09: validation with its issue', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    const result = editor.execute({
      type: 'layout.placeNodes',
      subjectArea: 'party',
      nodes: { order: { x: 400, y: 60 } },
    });
    expect(result).toMatchObject({
      ok: false,
      code: 'validation',
      message: `${BROKEN}layouts/party.json: entity "order" is not in subject area "party"`,
      issues: [
        {
          rule: 'R09',
          file: 'layouts/party.json',
          message: 'entity "order" is not in subject area "party"',
        },
      ],
    });
    expect(editor.model).toBe(model);
  });

  test('a node of an entity that does not exist is R09 too', async () => {
    const editor = createEditor(await exampleModel());
    expect(
      editor.execute({
        type: 'layout.placeNodes',
        nodes: { nope: { x: 0, y: 0 } },
      }),
    ).toMatchObject({
      ok: false,
      code: 'validation',
      message: `${BROKEN}layouts/_model.json: node for unknown entity "nope"`,
    });
  });

  test('the order of refusals: not-found before ambiguous-target, ambiguous-target before not editable', () => {
    // Not editable (a layout that is there) and the new file's place (no
    // layout there) cannot meet in one command, so they have no order.
    // The area is missing and its layouts are two: not-found first.
    const twoLayouts = createEditor(
      handModel({
        entities: [entityItem('a')],
        layouts: [
          layoutItem('layouts/p.json', { subjectArea: 'p', nodes: [] }),
          layoutItem('layouts/p2.json', { subjectArea: 'p', nodes: [] }),
        ],
      }),
    );
    const place = {
      type: 'layout.placeNodes',
      subjectArea: 'p',
      nodes: { a: { x: 0, y: 0 } },
    };
    expect(twoLayouts.execute(place)).toMatchObject({ code: 'not-found' });
    // Two layouts, each not editable: ambiguous-target first.
    const ambiguous = createEditor(
      handModel({
        entities: [entityItem('a')],
        subjectAreas: [areaItem('p', ['a'])],
        layouts: [
          layoutItem('layouts/p.json', { subjectArea: 'p', nodes: [] }),
          layoutItem('layouts/p2.json', { subjectArea: 'p', nodes: [] }),
        ],
      }),
    );
    expect(ambiguous.execute(place)).toMatchObject({
      code: 'ambiguous-target',
    });
  });

  test('an invalid command with a subject area that does not exist is invalid-command first', async () => {
    const { model } = await frozenExample();
    const editor = createEditor(model);
    for (const command of [
      { type: 'layout.placeNodes', subjectArea: 'nope', nodes: {} },
      {
        type: 'layout.update',
        subjectArea: 'nope',
        set: { display: { level: 'all' } },
      },
    ]) {
      expect(editor.execute(command)).toMatchObject({
        ok: false,
        code: 'invalid-command',
      });
    }
    expect(editor.model).toBe(model);
  });
});

describe('새 배치 파일의 자리 (FR-02, appendix B)', () => {
  test('AC-05: layouts/party.json reserved: layouts/party_2.json', async () => {
    const { editor } = await savedExample({
      reservedFiles: ['layouts/party.json'],
    });
    const result = succeeded(editor.execute(placeAddress));
    expect(layoutFiles(result.model)).toContain('layouts/party_2.json');
  });

  test('by key: Layouts/Party.json and layouts/party_2.json reserved give layouts/party_3.json', async () => {
    const { editor } = await savedExample({
      reservedFiles: ['Layouts/Party.json', 'layouts/party_2.json'],
    });
    const result = succeeded(editor.execute(placeAddress));
    expect(layoutFiles(result.model)).toContain('layouts/party_3.json');
  });

  test('a path an item of another list holds is in use', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a', {}, 'layouts/_model.json')],
      }),
    );
    const result = succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        nodes: { a: { x: 0, y: 0 } },
      }),
    );
    expect(layoutFiles(result.model)).toEqual(['layouts/_model_2.json']);
  });

  test('an initial path that differs only by key is not free, though its item is gone', () => {
    const editor = createEditor(
      handModel({
        entities: [entityItem('a')],
        subjectAreas: [areaItem('p', ['a'])],
        layouts: [layoutItem('layouts/P.json', { subjectArea: 'p' })],
      }),
    );
    const result = succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          { type: 'subjectArea.delete', id: 'p' },
          { type: 'subjectArea.create', id: 'p', name: 'p', entities: ['a'] },
          {
            type: 'layout.placeNodes',
            subjectArea: 'p',
            nodes: { a: { x: 0, y: 0 } },
          },
        ],
      }),
    );
    expect(layoutFiles(result.model)).toEqual(['layouts/p_2.json']);
  });

  test('the same initial path is free once its item is gone', async () => {
    const { editor } = await savedExample();
    const result = succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          { type: 'subjectArea.delete', id: 'catalog' },
          {
            type: 'subjectArea.create',
            id: 'catalog',
            name: '상품',
            entities: ['tag'],
          },
          {
            type: 'layout.placeNodes',
            subjectArea: 'catalog',
            nodes: { tag: { x: 0, y: 0 } },
          },
        ],
      }),
    );
    expect(layoutFiles(result.model)).toEqual([
      'layouts/sales.json',
      'layouts/catalog.json',
    ]);
  });

  test('within one execute the suffix of a name only grows: a freed _2 is not used again', async () => {
    const { editor } = await savedExample({
      reservedFiles: ['layouts/party.json'],
    });
    const result = succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          placeAddress,
          { type: 'subjectArea.delete', id: 'party' },
          {
            type: 'subjectArea.create',
            id: 'party',
            name: '고객',
            entities: ['address'],
          },
          placeAddress,
        ],
      }),
    );
    expect(result.ids).toEqual([null, null, 'party', null]);
    expect(layoutFiles(result.model)).toEqual([
      'layouts/catalog.json',
      'layouts/sales.json',
      'layouts/party_3.json',
    ]);
  });

  test('a model folder: the new file is under it', async () => {
    const files: Record<string, string> = {};
    for (const [path, text] of Object.entries(cachedExampleFiles())) {
      files[`billing/${path}`] = text;
    }
    const start = (await loadModel(createMemoryFileSystem(files), 'billing'))
      .model;
    const editor = createEditor(start);
    const result = succeeded(editor.execute(placeAddress));
    expect(layoutFiles(result.model)).toContain('billing/layouts/party.json');
  });

  test('a new layout file inside the dictionary folder: validation, the model the very same', () => {
    const manifest = (dictionaries: string[]) => ({
      file: 'model.yaml',
      data: { formatVersion: '0.1' as const, id: 'm', name: 'M', dictionaries },
    });
    for (const [dictionaries, folder] of [
      [['layouts'], 'layouts'],
      [['.'], '.'],
      [['Layouts/'], 'Layouts'],
    ] as const) {
      const model = deepFreeze(
        handModel({
          manifest: manifest([...dictionaries]),
          entities: [entityItem('a')],
          subjectAreas: [areaItem('p', ['a'])],
        }),
      );
      const editor = createEditor(model);
      expect(
        editor.execute({
          type: 'layout.placeNodes',
          subjectArea: 'p',
          nodes: { a: { x: 0, y: 0 } },
        }),
      ).toEqual({
        ok: false,
        code: 'validation',
        message: `layout of subject area "p" cannot be created: layouts/p.json is inside the dictionary folder ${folder}`,
        issues: [],
      });
      expect(
        editor.execute({
          type: 'layout.update',
          set: { display: { level: 'key' } },
        }),
      ).toEqual({
        ok: false,
        code: 'validation',
        message: `layout of the whole model cannot be created: layouts/_model.json is inside the dictionary folder ${folder}`,
        issues: [],
      });
      expect(editor.model).toBe(model);
      // Nothing to make: no refusal.
      expect(
        editor.execute({ type: 'layout.update', unset: ['display'] }).ok,
      ).toBe(true);
    }
  });

  test('a new layout file inside the dictionary folder that would also break R09: the folder refusal first', () => {
    const model = deepFreeze(
      handModel({
        manifest: {
          file: 'model.yaml',
          data: {
            formatVersion: '0.1' as const,
            id: 'm',
            name: 'M',
            dictionaries: ['layouts'],
          },
        },
        entities: [entityItem('a'), entityItem('b')],
        subjectAreas: [areaItem('p', ['a'])],
      }),
    );
    const editor = createEditor(model);
    // b is not in p: R09, were the file made.
    expect(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'p',
        nodes: { b: { x: 0, y: 0 } },
      }),
    ).toEqual({
      ok: false,
      code: 'validation',
      message:
        'layout of subject area "p" cannot be created: layouts/p.json is inside the dictionary folder layouts',
      issues: [],
    });
    expect(editor.model).toBe(model);
  });

  test.each([
    ['null', null],
    ['an array', []],
    ['a string', 'x'],
  ])(
    'a layout whose data is %s belongs to no target: a new file beside it, the frozen input the same',
    (_name, data) => {
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a')],
          subjectAreas: [areaItem('p', ['a'])],
          layouts: [
            {
              file: 'layouts/_model.json',
              data,
            } as unknown as ModelItem<LayoutData>,
            {
              file: 'layouts/p.json',
              data,
            } as unknown as ModelItem<LayoutData>,
          ],
        }),
      );
      const before = snapshotOf(model);
      const whole = createEditor(model);
      const placed = succeeded(
        whole.execute({
          type: 'layout.placeNodes',
          nodes: { a: { x: 1, y: 2 } },
        }),
      );
      expect(layoutFiles(placed.model)).toEqual([
        'layouts/_model.json',
        'layouts/p.json',
        'layouts/_model_2.json',
      ]);
      expect(layoutAt(placed.model, 'layouts/_model_2.json')).toEqual({
        formatVersion: '0.1',
        nodes: { a: { x: 1, y: 2 } },
      });
      const area = createEditor(model);
      const updated = succeeded(
        area.execute({
          type: 'layout.update',
          subjectArea: 'p',
          set: { display: { level: 'key' } },
        }),
      );
      expect(layoutFiles(updated.model)).toEqual([
        'layouts/_model.json',
        'layouts/p.json',
        'layouts/p_2.json',
      ]);
      expect(layoutAt(updated.model, 'layouts/p_2.json')).toEqual({
        formatVersion: '0.1',
        subjectArea: 'p',
        display: { level: 'key' },
        nodes: {},
      });
      expect(snapshotOf(model)).toEqual(before);
    },
  );

  // The validator reads only own data properties: a getter that throws
  // leaves the item to the schema check, one that answers makes it a layout
  // of the whole model (R09 then refuses a second one).
  test.each([
    [
      'a throwing getter',
      {
        get() {
          throw new Error('subjectArea read');
        },
      },
      true,
    ],
    ['an accessor to "p"', { get: () => 'p' }, false],
  ])(
    'a layout whose subjectArea is %s belongs to no target: the healthy area layout is edited, the whole model gets a new file, the frozen input the same',
    (_name, accessor, wholeMade) => {
      const odd: Record<string, unknown> = { formatVersion: '0.1', nodes: {} };
      Object.defineProperty(odd, 'subjectArea', {
        ...accessor,
        enumerable: false,
      });
      // Frozen first, so deepFreeze never walks (and reads) it.
      Object.freeze(odd.nodes);
      Object.freeze(odd);
      const oddItem = {
        file: 'layouts/_model.json',
        data: odd,
      } as unknown as ModelItem<LayoutData>;
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a')],
          subjectAreas: [areaItem('p', ['a'])],
          layouts: [
            oddItem,
            layoutItem('layouts/p.json', { subjectArea: 'p' }),
          ],
        }),
      );
      const before = snapshotOf({ ...model, layouts: model.layouts.slice(1) });
      const place = succeeded(
        createEditor(model).execute({
          type: 'layout.placeNodes',
          subjectArea: 'p',
          nodes: { a: { x: 1, y: 2 } },
        }),
      );
      expect(layoutFiles(place.model)).toEqual([
        'layouts/_model.json',
        'layouts/p.json',
      ]);
      expect(layoutAt(place.model, 'layouts/p.json')?.nodes).toEqual({
        a: { x: 1, y: 2 },
      });
      const update = succeeded(
        createEditor(model).execute({
          type: 'layout.update',
          subjectArea: 'p',
          set: { display: { level: 'key' } },
        }),
      );
      expect(layoutFiles(update.model)).toEqual([
        'layouts/_model.json',
        'layouts/p.json',
      ]);
      expect(layoutAt(update.model, 'layouts/p.json')?.display).toEqual({
        level: 'key',
      });
      for (const command of [
        { type: 'layout.placeNodes', nodes: { a: { x: 3, y: 4 } } },
        { type: 'layout.update', set: { display: { level: 'key' } } },
      ]) {
        const editor = createEditor(model);
        const result = editor.execute(command);
        if (!wholeMade) {
          expect(result).toMatchObject({
            ok: false,
            code: 'validation',
            message: `${BROKEN}layouts/_model_2.json: second layout for the whole model`,
          });
          expect(editor.model).toBe(model);
          continue;
        }
        const whole = succeeded(result);
        expect(layoutFiles(whole.model)).toEqual([
          'layouts/_model.json',
          'layouts/p.json',
          'layouts/_model_2.json',
        ]);
        expect(whole.model.layouts[0]).toBe(oddItem);
      }
      expect(model.layouts[0]).toBe(oddItem);
      expect(oddItem.data).toBe(odd);
      expect(Object.getOwnPropertyDescriptor(odd, 'subjectArea')).toEqual({
        ...accessor,
        set: undefined,
        enumerable: false,
        configurable: false,
      });
      expect(snapshotOf({ ...model, layouts: model.layouts.slice(1) })).toEqual(
        before,
      );
    },
  );

  test.each([
    ['null', null],
    ['an array', []],
    ['a string', 'x'],
    ['an object with a throwing subjectArea getter', 'getter'],
  ])(
    'entity.delete, subjectArea.removeEntities and subjectArea.delete pass over a layout whose data is %s',
    (_name, kind) => {
      let data: unknown = kind;
      if (kind === 'getter') {
        const odd: Record<string, unknown> = {
          formatVersion: '0.1',
          nodes: { a: { x: 0, y: 0 } },
        };
        Object.defineProperty(odd, 'subjectArea', {
          get() {
            throw new Error('subjectArea read');
          },
        });
        Object.defineProperty(odd, 'nodes', {
          get() {
            throw new Error('nodes read');
          },
        });
        data = Object.freeze(odd);
      }
      const oddItem = {
        file: 'layouts/odd.json',
        data,
      } as unknown as ModelItem<LayoutData>;
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a'), entityItem('b')],
          subjectAreas: [areaItem('p', ['a', 'b'])],
          layouts: [
            oddItem,
            layoutItem('layouts/p.json', {
              subjectArea: 'p',
              nodes: { a: { x: 0, y: 0 }, b: { x: 9, y: 9 } },
            }),
          ],
        }),
      );
      const removedEntity = succeeded(
        createEditor(model).execute({ type: 'entity.delete', id: 'a' }),
      );
      expect(removedEntity.model.layouts[0]).toBe(oddItem);
      expect(layoutAt(removedEntity.model, 'layouts/p.json')?.nodes).toEqual({
        b: { x: 9, y: 9 },
      });
      const removedMember = succeeded(
        createEditor(model).execute({
          type: 'subjectArea.removeEntities',
          id: 'p',
          entities: ['b'],
        }),
      );
      expect(removedMember.model.layouts[0]).toBe(oddItem);
      expect(layoutAt(removedMember.model, 'layouts/p.json')?.nodes).toEqual({
        a: { x: 0, y: 0 },
      });
      const removedArea = succeeded(
        createEditor(model).execute({ type: 'subjectArea.delete', id: 'p' }),
      );
      expect(layoutFiles(removedArea.model)).toEqual(['layouts/odd.json']);
      expect(removedArea.model.layouts[0]).toBe(oddItem);
      expect(model.layouts[0]).toBe(oddItem);
    },
  );

  describe('accessor properties on the targeted layout: no getter runs', () => {
    /** A throwing getter, enumerable unless said otherwise. */
    const throwing = (name: string, enumerable = true): PropertyDescriptor => ({
      get() {
        throw new Error(`${name} read`);
      },
      enumerable,
    });

    /** `record` with `key` set to the accessor `descriptor`, frozen. */
    function withAccessor<T extends object>(
      record: T,
      key: string,
      descriptor: PropertyDescriptor,
    ): T {
      Object.defineProperty(record, key, descriptor);
      return Object.freeze(record);
    }

    /** A frozen hand model with `p` = [a, b] and the layout `data` at layouts/p.json. */
    function modelWith(data: object) {
      const item = {
        file: 'layouts/p.json',
        data,
      } as unknown as ModelItem<LayoutData>;
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a'), entityItem('b')],
          subjectAreas: [areaItem('p', ['a', 'b'])],
          layouts: [item],
        }),
      );
      return { model, item };
    }

    test('a throwing nodes getter: placeNodes refused as unfixable, update still edits display and keeps the accessor, the frozen input the same', () => {
      const nodesGetter = throwing('nodes');
      const data = withAccessor(
        { formatVersion: '0.1', subjectArea: 'p' },
        'nodes',
        nodesGetter,
      );
      const { model, item } = modelWith(data);
      const place = createEditor(model);
      expect(
        place.execute({
          type: 'layout.placeNodes',
          subjectArea: 'p',
          nodes: { a: { x: 1, y: 2 } },
        }),
      ).toEqual({
        ok: false,
        code: 'validation',
        message:
          'layout layouts/p.json cannot be edited: its nodes are not an object',
        issues: [],
      });
      expect(place.model).toBe(model);
      const updated = succeeded(
        createEditor(model).execute({
          type: 'layout.update',
          subjectArea: 'p',
          set: { display: { level: 'key' } },
        }),
      );
      const after = updated.model.layouts[0]!.data;
      expect(Object.getOwnPropertyDescriptor(after, 'display')?.value).toEqual({
        level: 'key',
      });
      expect(Object.getOwnPropertyDescriptor(after, 'nodes')?.get).toBe(
        nodesGetter.get,
      );
      expect(model.layouts[0]).toBe(item);
      expect(item.data).toBe(data);
      expect(Object.hasOwn(data, 'display')).toBe(false);
      expect(Object.getOwnPropertyDescriptor(data, 'nodes')?.get).toBe(
        nodesGetter.get,
      );
    });

    test.each([
      ['the display', 'display'],
      ['a key of the display', 'display.level'],
    ])(
      'a throwing getter on %s: set.display refused as unfixable, unset display goes, placeNodes keeps it, the frozen input the same',
      (_name, where) => {
        const display =
          where === 'display'
            ? undefined
            : withAccessor({ names: 'logical' }, 'level', throwing('level'));
        const data = { formatVersion: '0.1', subjectArea: 'p' } as Record<
          string,
          unknown
        >;
        if (display) data.display = display;
        else Object.defineProperty(data, 'display', throwing('display'));
        data.nodes = Object.freeze({ a: Object.freeze({ x: 0, y: 0 }) });
        Object.freeze(data);
        const { model, item } = modelWith(data);
        const editor = createEditor(model);
        expect(
          editor.execute({
            type: 'layout.update',
            subjectArea: 'p',
            set: { display: { names: 'physical' } },
          }),
        ).toEqual({
          ok: false,
          code: 'validation',
          message:
            'layout layouts/p.json cannot be edited: its display is not an object',
          issues: [],
        });
        expect(editor.model).toBe(model);
        const unset = succeeded(
          createEditor(model).execute({
            type: 'layout.update',
            subjectArea: 'p',
            unset: ['display'],
          }),
        );
        const left = unset.model.layouts[0]!.data;
        expect(Object.hasOwn(left, 'display')).toBe(false);
        expect(left).toEqual({
          formatVersion: '0.1',
          subjectArea: 'p',
          nodes: { a: { x: 0, y: 0 } },
        });
        const placed = succeeded(
          createEditor(model).execute({
            type: 'layout.placeNodes',
            subjectArea: 'p',
            nodes: { b: { x: 5, y: 6 } },
          }),
        );
        const now = placed.model.layouts[0]!.data;
        expect(Object.getOwnPropertyDescriptor(now, 'nodes')?.value).toEqual({
          a: { x: 0, y: 0 },
          b: { x: 5, y: 6 },
        });
        expect(Object.hasOwn(now, 'display')).toBe(true);
        expect(model.layouts[0]).toBe(item);
        expect(item.data).toBe(data);
        expect(Object.getOwnPropertyDescriptor(data, 'nodes')?.value).toEqual({
          a: { x: 0, y: 0 },
        });
      },
    );

    test("throwing getters on a node and on a node's x: placeNodes replaces x and y, keeps the node's other fields, the frozen input the same", () => {
      const nodeA = withAccessor({ y: 0, width: 300 }, 'x', throwing('x'));
      const nodes = withAccessor({ a: nodeA }, 'b', throwing('b'));
      const data = Object.freeze({
        formatVersion: '0.1',
        subjectArea: 'p',
        nodes,
      });
      const { model, item } = modelWith(data);
      const placed = succeeded(
        createEditor(model).execute({
          type: 'layout.placeNodes',
          subjectArea: 'p',
          nodes: { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } },
        }),
      );
      expect(layoutAt(placed.model, 'layouts/p.json')?.nodes).toEqual({
        a: { y: 2, width: 300, x: 1 },
        b: { x: 3, y: 4 },
      });
      expect(model.layouts[0]).toBe(item);
      expect(item.data).toBe(data);
      expect(data.nodes).toBe(nodes);
      expect(Object.getOwnPropertyDescriptor(nodes, 'b')?.get).toBeDefined();
      expect(Object.getOwnPropertyDescriptor(nodeA, 'x')?.get).toBeDefined();
      expect(Object.getOwnPropertyDescriptor(nodeA, 'y')?.value).toBe(0);
    });

    test.each([
      ['a non-enumerable throwing getter', 'accessor'],
      ['a non-enumerable data property', 'data'],
    ])(
      'display.level is %s: set.display refused as unfixable, the frozen input the same, no getter runs',
      (_name, kind) => {
        let reads = 0;
        const display: Record<string, unknown> = { names: 'logical' };
        Object.defineProperty(
          display,
          'level',
          kind === 'accessor'
            ? {
                get() {
                  reads += 1;
                  throw new Error('level read');
                },
                enumerable: false,
              }
            : { value: 'key', enumerable: false },
        );
        Object.freeze(display);
        const data = Object.freeze({
          formatVersion: '0.1',
          subjectArea: 'p',
          display,
          nodes: Object.freeze({ a: Object.freeze({ x: 0, y: 0 }) }),
        });
        const { model, item } = modelWith(data);
        const descriptor = Object.getOwnPropertyDescriptor(display, 'level');
        const editor = createEditor(model);
        // The editor's first validateModel reads it through Ajv, as for any
        // accessor (see above); the command itself must not.
        reads = 0;
        expect(
          editor.execute({
            type: 'layout.update',
            subjectArea: 'p',
            set: { display: { names: 'physical' } },
          }),
        ).toEqual({
          ok: false,
          code: 'validation',
          message:
            'layout layouts/p.json cannot be edited: its display is not an object',
          issues: [],
        });
        expect(editor.model).toBe(model);
        expect(model.layouts[0]).toBe(item);
        expect(item.data).toBe(data);
        expect(data.display).toBe(display);
        expect(Object.getOwnPropertyDescriptor(display, 'level')).toEqual(
          descriptor,
        );
        expect(Object.getOwnPropertyDescriptor(display, 'names')?.value).toBe(
          'logical',
        );
        expect(reads).toBe(0);
      },
    );
  });

  describe('own keys of layout data in the cascades: no getter runs, no key is lost', () => {
    test.each([
      ['a plain object', 'object'],
      ['an array', 'array'],
    ])(
      'entity.delete of order with a layout whose data is %s holding the order node and an enumerable throwing subjectArea getter: succeeds, the getter never runs, the input the same',
      async (_name, kind) => {
        let reads = 0;
        const nodes = Object.freeze({
          order: Object.freeze({ x: 1, y: 2 }),
          customer: Object.freeze({ x: 3, y: 4 }),
        });
        const fields = { formatVersion: '0.1', nodes };
        const data: object =
          kind === 'array' ? Object.assign([], fields) : fields;
        const getter = () => {
          reads += 1;
          throw new Error('subjectArea read');
        };
        Object.defineProperty(data, 'subjectArea', {
          get: getter,
          enumerable: true,
        });
        // Frozen first, so deepFreeze never walks (and reads) it.
        Object.freeze(data);
        const oddItem = {
          file: 'layouts/odd.json',
          data,
        } as unknown as ModelItem<LayoutData>;
        const { model: example } = await frozenExample();
        const model = deepFreeze({
          ...example,
          layouts: [...example.layouts, oddItem],
        });
        const before = snapshotOf(example);
        const result = succeeded(
          createEditor(model).execute({ type: 'entity.delete', id: 'order' }),
        );
        expect(reads).toBe(0);
        const after = result.model.layouts.find(
          (item) => item.file === 'layouts/odd.json',
        )!;
        if (kind === 'array') {
          // An array is not a layout object: the cascade passes over it.
          expect(after).toBe(oddItem);
        } else {
          expect(
            Object.getOwnPropertyDescriptor(after.data, 'nodes')?.value,
          ).toEqual({ customer: { x: 3, y: 4 } });
          expect(
            Object.getOwnPropertyDescriptor(after.data, 'subjectArea'),
          ).toMatchObject({ get: getter, enumerable: true });
        }
        expect(
          layoutAt(result.model, 'layouts/sales.json')?.nodes,
        ).not.toHaveProperty('order');
        expect(model.layouts.at(-1)).toBe(oddItem);
        expect(oddItem.data).toBe(data);
        expect(Object.getOwnPropertyDescriptor(data, 'nodes')?.value).toBe(
          nodes,
        );
        expect(nodes).toEqual({
          order: { x: 1, y: 2 },
          customer: { x: 3, y: 4 },
        });
        expect(Object.getOwnPropertyDescriptor(data, 'subjectArea')).toEqual({
          get: getter,
          set: undefined,
          enumerable: true,
          configurable: false,
        });
        expect(snapshotOf(example)).toEqual(before);
        expect(reads).toBe(0);
      },
    );

    // A non-enumerable key is not written, so the layout's text is the same
    // after the edge goes and the editor keeps the start item (spec FR-08);
    // the validator still reads that edge, so the command is refused. Before,
    // the cascade copy lost the key and `removeEdges` threw (`internal`).
    test('relationship.delete with a layout whose edges is a non-enumerable data property: refused as validation, not internal, the frozen input the same', async () => {
      const { model: example } = await frozenExample();
      const at = example.layouts.findIndex(
        (item) => item.file === 'layouts/sales.json',
      );
      const sales = example.layouts[at]!.data;
      const edges = sales.edges;
      const data: Record<string, unknown> = { ...sales };
      delete data.edges;
      Object.defineProperty(data, 'edges', { value: edges, enumerable: false });
      Object.freeze(data);
      const oddItem = {
        file: 'layouts/sales.json',
        data,
      } as unknown as ModelItem<LayoutData>;
      const layouts = example.layouts.slice();
      layouts[at] = oddItem;
      const model = deepFreeze({ ...example, layouts });
      const editor = createEditor(model);
      expect(
        editor.execute({ type: 'relationship.delete', id: 'order_bills_to' }),
      ).toMatchObject({
        ok: false,
        code: 'validation',
        message: `${BROKEN}layouts/sales.json: edge for unknown relationship "order_bills_to"`,
      });
      expect(editor.model).toBe(model);
      expect(model.layouts[at]).toBe(oddItem);
      expect(Object.getOwnPropertyDescriptor(data, 'edges')).toEqual({
        value: edges,
        writable: false,
        enumerable: false,
        configurable: false,
      });
      expect(Object.keys(edges!)).toEqual(['order_bills_to']);
    });

    test('a non-enumerable subjectArea data property stays through a cascade copy: the layout keeps belonging to its area', () => {
      const data: Record<string, unknown> = {
        formatVersion: '0.1',
        nodes: Object.freeze({
          a: Object.freeze({ x: 0, y: 0 }),
          b: Object.freeze({ x: 9, y: 9 }),
        }),
      };
      Object.defineProperty(data, 'subjectArea', {
        value: 'p',
        enumerable: false,
      });
      Object.freeze(data);
      const item = {
        file: 'layouts/p.json',
        data,
      } as unknown as ModelItem<LayoutData>;
      const model = deepFreeze(
        handModel({
          entities: [entityItem('a'), entityItem('b')],
          subjectAreas: [areaItem('p', ['a', 'b'])],
          layouts: [item],
        }),
      );
      const editor = createEditor(model);
      succeeded(editor.execute({ type: 'entity.delete', id: 'a' }));
      const copied = editor.model.layouts[0]!.data;
      expect(copied).not.toBe(data);
      expect(Object.getOwnPropertyDescriptor(copied, 'subjectArea')).toEqual({
        value: 'p',
        writable: true,
        enumerable: false,
        configurable: true,
      });
      expect(copied.nodes).toEqual({ b: { x: 9, y: 9 } });
      const placed = succeeded(
        editor.execute({
          type: 'layout.placeNodes',
          subjectArea: 'p',
          nodes: { b: { x: 5, y: 6 } },
        }),
      );
      expect(layoutFiles(placed.model)).toEqual(['layouts/p.json']);
      expect(layoutAt(placed.model, 'layouts/p.json')?.nodes).toEqual({
        b: { x: 5, y: 6 },
      });
      expect(model.layouts[0]).toBe(item);
      expect(Object.getOwnPropertyDescriptor(data, 'subjectArea')?.value).toBe(
        'p',
      );
      expect(data.nodes).toEqual({ a: { x: 0, y: 0 }, b: { x: 9, y: 9 } });
    });
  });

  test('AC-07: listReservedFiles lists what is right under layouts/ too', async () => {
    const fs = createMemoryFileSystem({
      ...cachedExampleFiles(),
      'layouts/old/a.json': '{}',
    });
    const found = await listReservedFiles(fs, '');
    expect(found).toContain('layouts/catalog.json');
    expect(found).toContain('layouts/sales.json');
    expect(found).toContain('layouts/old');
    const editor = createEditor((await loadModel(fs, '')).model, {
      reservedFiles: [...found, 'layouts/party.json'],
    });
    const result = succeeded(editor.execute(placeAddress));
    expect(layoutFiles(result.model)).toContain('layouts/party_2.json');
  });

  test('appendix B: a broken file left out by loadModel at layouts/sales.json makes sales_2.json with reservedFiles; without them the save refuses', async () => {
    const files = cachedExampleFiles();
    files['layouts/sales.json'] = '{ "formatVersion": "0.1" }\n';
    const fs = recordingFileSystem(files);
    const start = (await loadModel(fs, '')).model;
    expect(layoutFiles(start)).toEqual(['layouts/catalog.json']);
    const sales = {
      type: 'layout.placeNodes',
      subjectArea: 'sales',
      nodes: { order: { x: 0, y: 0 } },
    };
    const reserved = createEditor(start, {
      reservedFiles: await listReservedFiles(fs, ''),
    });
    expect(layoutFiles(succeeded(reserved.execute(sales)).model)).toContain(
      'layouts/sales_2.json',
    );
    const bare = createEditor(start);
    succeeded(bare.execute(sales));
    await expect(writeChanges(fs, start, bare.model)).rejects.toThrow(
      'Cannot save: layouts/sales.json already exists and is not part of the model',
    );
  });
});

describe('묶음, 연쇄, 실행 취소 (FR-01, AC-05~07)', () => {
  test('entity.create with an id and placeNodes in one batch: ids [id, null], one step of history', async () => {
    const { fs, start, editor } = await savedExample();
    const result = succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          {
            type: 'entity.create',
            id: 'delivery',
            name: '배송',
            subjectArea: 'sales',
          },
          {
            type: 'layout.placeNodes',
            subjectArea: 'sales',
            nodes: { delivery: { x: 1060, y: 40 } },
          },
        ],
      }),
    );
    expect(result.ids).toEqual(['delivery', null]);
    expect(
      layoutAt(result.model, 'layouts/sales.json')!.nodes.delivery,
    ).toEqual({ x: 1060, y: 40 });
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: [
        'entities/delivery.yaml',
        'layouts/sales.json',
        'subject-areas/sales.yaml',
      ],
      removed: [],
    });
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
    expect(editor.canUndo).toBe(false);
  });

  test('entity.create with subjectArea and subjectArea.addEntities make no node', async () => {
    const editor = createEditor(await exampleModel());
    const result = succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          { type: 'entity.create', id: 'x', name: 'X', subjectArea: 'sales' },
          { type: 'subjectArea.addEntities', id: 'sales', entities: ['tag'] },
        ],
      }),
    );
    const nodes = layoutAt(result.model, 'layouts/sales.json')!.nodes;
    expect(Object.hasOwn(nodes, 'x')).toBe(false);
    expect(Object.hasOwn(nodes, 'tag')).toBe(false);
  });

  /** The example with AC-05's party layout made and saved. */
  async function withPartyLayout() {
    const { fs, start, editor } = await savedExample();
    succeeded(
      editor.execute({
        type: 'layout.placeNodes',
        subjectArea: 'party',
        nodes: {
          address: { x: 400, y: 60 },
          customer: { x: 40, y: 40 },
          personal_customer: { x: 40, y: 320 },
        },
      }),
    );
    await writeChanges(fs, start, editor.model);
    return { fs, saved: editor.model, editor };
  }

  test('AC-07: entity.delete address takes its node out of the new party layout', async () => {
    const { editor } = await withPartyLayout();
    const result = succeeded(
      editor.execute({ type: 'entity.delete', id: 'address' }),
    );
    expect(
      Object.keys(layoutAt(result.model, 'layouts/party.json')!.nodes),
    ).toEqual(['customer', 'personal_customer']);
  });

  test('AC-07: subjectArea.removeEntities party [customer] takes that node out', async () => {
    const { editor } = await withPartyLayout();
    const result = succeeded(
      editor.execute({
        type: 'subjectArea.removeEntities',
        id: 'party',
        entities: ['customer'],
      }),
    );
    expect(
      Object.keys(layoutAt(result.model, 'layouts/party.json')!.nodes),
    ).toEqual(['address', 'personal_customer']);
  });

  test('AC-07: subjectArea.delete party removes layouts/party.json', async () => {
    const { fs, saved, editor } = await withPartyLayout();
    succeeded(editor.execute({ type: 'subjectArea.delete', id: 'party' }));
    expect(await writeChanges(fs, saved, editor.model)).toEqual({
      written: [],
      removed: ['layouts/party.json', 'subject-areas/party.yaml'],
    });
  });

  test('AC-05: a made layout, saved, undone and saved: removed is layouts/party.json and the bytes come back', async () => {
    const { fs, start, editor } = await savedExample();
    const startFiles = await adapterFiles(fs);
    succeeded(editor.execute(placeAddress));
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/party.json'],
      removed: [],
    });
    const middle = editor.model;
    const middleFiles = await adapterFiles(fs);
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
    expect(await writeChanges(fs, middle, editor.model)).toEqual({
      written: [],
      removed: ['layouts/party.json'],
    });
    expect(await adapterFiles(fs)).toEqual(startFiles);
    succeeded(editor.redo());
    expect(editor.model).toBe(middle);
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/party.json'],
      removed: [],
    });
    expect(await adapterFiles(fs)).toEqual(middleFiles);
  });

  test('an update of sales, saved and undone, gives the bytes back', async () => {
    const { fs, start, editor } = await savedExample();
    const startFiles = await adapterFiles(fs);
    succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          {
            type: 'layout.update',
            subjectArea: 'sales',
            set: { display: { level: 'key' } },
            unset: ['display.names'],
          },
          {
            type: 'layout.placeNodes',
            subjectArea: 'sales',
            nodes: { order: { x: 0, y: 0 }, tag: { x: 5, y: 5 } },
          },
          { type: 'subjectArea.addEntities', id: 'sales', entities: ['tag'] },
        ],
      }),
    );
    expect(await writeChanges(fs, start, editor.model)).toEqual({
      written: ['layouts/sales.json', 'subject-areas/sales.yaml'],
      removed: [],
    });
    const middle = editor.model;
    succeeded(editor.undo());
    await writeChanges(fs, middle, editor.model);
    expect(await adapterFiles(fs)).toEqual(startFiles);
  });
});
