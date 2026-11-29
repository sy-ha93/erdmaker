import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AttributeData, Model } from '../model/types.js';
import {
  exampleModel,
  handModel,
  loadFiles,
  emptyFiles,
} from '../testing/editing.js';
import { SAMPLE_COMMANDS } from '../testing/commands.js';
import { strippedExample } from '../testing/stripped-example.js';
import { attr, entity, from, rel } from '../testing/link-models.js';
import { LINK_WORK_KINDS } from '../testing/link-work.js';
import { entityNow, pass, workingOf } from '../testing/phase-harness.js';
import { createEditor } from './editor.js';
import { updateEntity } from './handlers/entity.js';
import { markEntity } from './sync/marks.js';
import { reconcile } from './sync/reconcile.js';
import { noteWork } from './work.js';

vi.mock('./handlers/entity.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./handlers/entity.js')>();
  return { ...actual, updateEntity: vi.fn(actual.updateEntity) };
});
vi.mock('./sync/reconcile.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sync/reconcile.js')>();
  return { ...actual, reconcile: vi.fn(actual.reconcile) };
});
vi.mock('./work.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./work.js')>();
  return { ...actual, noteWork: vi.fn() };
});

const actualEntity = await vi.importActual<
  typeof import('./handlers/entity.js')
>('./handlers/entity.js');
const actualReconcile = await vi.importActual<
  typeof import('./sync/reconcile.js')
>('./sync/reconcile.js');

beforeEach(() => {
  vi.mocked(updateEntity).mockReset();
  vi.mocked(updateEntity).mockImplementation(actualEntity.updateEntity);
  vi.mocked(reconcile).mockReset();
  vi.mocked(reconcile).mockImplementation(actualReconcile.reconcile);
  vi.mocked(noteWork).mockClear();
});

afterEach(() => {
  vi.mocked(updateEntity).mockImplementation(actualEntity.updateEntity);
});

/** `entity.update` as a handler that also marks `marks` (as the handlers of Phase 5–7 will). */
function marking(...marks: string[]) {
  vi.mocked(updateEntity).mockImplementation((command, working) => {
    const done = actualEntity.updateEntity(command, working);
    for (const id of marks) markEntity(working, id);
    return done;
  });
}

const note = (id: string, text: string) => ({
  type: 'entity.update',
  id,
  set: { note: text },
});

// p → c non-identifying; c lacks its target.
const unsynced = (): Model =>
  handModel({
    entities: [
      entity('p', ['id'], [['pk', 'primary', ['id']]]),
      entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
    ],
    relationships: [rel('r', 'non-identifying', 'p', 'c')],
  });

describe('편집기와 맞추기 단계', () => {
  test('the F03 sample commands on a model with no link call no reconcile and report no link work', async () => {
    // The relationship and subtype samples mark their children (F04 FR-04).
    // Since Phase 7 the F03 handlers mark too, so the example's samples run
    // on the stripped example: a model with no link, where no work of a
    // link kind may be reported (the F03 work counts sum every kind).
    const f03 = SAMPLE_COMMANDS.filter(
      (sample) => !/^(?:relationship|subtype)\./.test(sample.command.type),
    );
    expect(f03).toHaveLength(SAMPLE_COMMANDS.length - 9);
    for (const sample of f03) {
      const start =
        sample.start === 'example'
          ? await strippedExample()
          : await loadFiles(emptyFiles());
      const editor = createEditor(start);
      for (const before of sample.before ?? []) editor.execute(before);
      vi.mocked(noteWork).mockClear();
      editor.execute(sample.command);
      editor.execute({ type: 'batch', commands: [sample.command] });
      const kinds = vi
        .mocked(noteWork)
        .mock.calls.filter(([kind]) => LINK_WORK_KINDS.has(kind));
      expect(kinds, sample.command.type).toEqual([]);
    }
    expect(vi.mocked(reconcile)).not.toHaveBeenCalled();
  });

  test('a marked entity is reconciled after its sub-command, and the result is the one the editor keeps', () => {
    const editor = createEditor(unsynced());
    marking('c');
    const result = editor.execute(note('p', 'n'));
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(vi.mocked(reconcile)).toHaveBeenCalledTimes(2);
    const c = editor.model.entities.find((e) => e.data.id === 'c')!.data;
    expect(c.attributes[1]).toEqual({
      id: 'id',
      name: 'id',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'id')],
    });
    expect(editor.undo()).toMatchObject({ ok: true });
    expect(
      editor.model.entities.find((e) => e.data.id === 'c')!.data.attributes,
    ).toHaveLength(1);
  });

  test('a phase that throws is that sub-command’s internal refusal, with its index in a batch', () => {
    const editor = createEditor(unsynced());
    const model = editor.model;
    marking('c');
    vi.mocked(reconcile).mockImplementation(() => {
      throw new Error('boom');
    });
    expect(editor.execute(note('p', 'a'))).toEqual({
      ok: false,
      code: 'internal',
      message: 'Unexpected error: boom',
      issues: [],
    });
    expect(
      editor.execute({
        type: 'batch',
        commands: [
          {
            type: 'attribute.update',
            entity: 'p',
            id: 'id',
            set: { note: 'x' },
          },
          note('p', 'b'),
        ],
      }),
    ).toEqual({
      ok: false,
      code: 'internal',
      message: 'commands[1]: Unexpected error: boom',
      issues: [],
      index: 1,
    });
    expect(editor.model).toBe(model);
  });

  test('a phase refusal is the sub-command’s: validation with no issues, the index and prefix in a batch', () => {
    // c.x merged from p.x and q.x, which differ.
    const model = handModel({
      entities: [
        entity('c', [
          attr('x', { migratedFrom: [from('pc', 'x'), from('qc', 'x')] }),
        ]),
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity(
          'q',
          [attr('x', { type: { base: 'string' } })],
          [['pk', 'primary', ['x']]],
        ),
      ],
      relationships: [
        rel('pc', 'non-identifying', 'p', 'c'),
        rel('qc', 'non-identifying', 'q', 'c'),
      ],
    });
    const editor = createEditor(model);
    marking('c');
    const message =
      'The command would break the model: attribute "x" of entity "c" would get different values from "pc" (p.x) and "qc" (q.x): give one of them a rolename';
    expect(editor.execute(note('p', 'a'))).toEqual({
      ok: false,
      code: 'validation',
      message,
      issues: [],
    });
    vi.mocked(updateEntity).mockImplementationOnce(actualEntity.updateEntity);
    expect(
      editor.execute({
        type: 'batch',
        commands: [note('p', 'a'), note('p', 'b')],
      }),
    ).toEqual({
      ok: false,
      code: 'validation',
      message: `commands[1]: ${message}`,
      issues: [],
      index: 1,
    });
    expect(editor.model).toBe(model);
  });

  test('the ids a phase makes grow within one execute and start again in the next (F03 FR-05)', () => {
    // c has an attribute of id x and another name: each new target of p.x is x_<n>.
    const model = handModel({
      entities: [
        entity('c', [attr('x', { name: 'other' })]),
        entity('p', [attr('x', { name: 'px' })], [['pk', 'primary', ['x']]]),
        entity('q', [attr('x', { name: 'qx' })], [['pk', 'primary', ['x']]]),
      ],
      relationships: [rel('pc', 'non-identifying', 'p', 'c')],
    });
    const run = () => {
      const w = workingOf(model);
      const ids: string[][] = [];
      const c = w.positions('entities', 'c')[0]!;
      pass(w, () => markEntity(w, 'c'));
      ids.push(entityNow(w, 'c').attributes.map((a: AttributeData) => a.id));
      // The next sub-command: p → c goes and q → c comes.
      pass(w, () => {
        w.remove('relationships', w.linksWithId('pc')[0]!.position);
        w.append('relationships', rel('qc', 'non-identifying', 'q', 'c'));
        markEntity(w, 'c');
      });
      ids.push(entityNow(w, 'c').attributes.map((a: AttributeData) => a.id));
      expect(w.positions('entities', 'c')).toEqual([c]);
      return ids;
    };
    expect(run()).toEqual([
      ['x', 'x_2'],
      ['x', 'x_3'],
    ]);
    expect(run()).toEqual([
      ['x', 'x_2'],
      ['x', 'x_3'],
    ]);
  });

  test('the example: an F03 command whose handler marks nothing leaves every entity as it was', async () => {
    const editor = createEditor(await exampleModel());
    const before = editor.model;
    const done = editor.execute(note('order', 'n'));
    expect(done.ok).toBe(true);
    for (const [i, item] of editor.model.entities.entries()) {
      if (item.data.id !== 'order') expect(item).toBe(before.entities[i]);
    }
  });
});
