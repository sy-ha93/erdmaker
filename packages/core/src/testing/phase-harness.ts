import { InitialPaths } from '../command/paths.js';
import {
  type PhaseOptions,
  type PhaseResult,
  runPhase,
} from '../command/sync/phase.js';
import { reconcile } from '../command/sync/reconcile.js';
import { Roots } from '../command/sync/roots.js';
import { phaseStart } from '../command/sync/start.js';
import { type Item, Working } from '../command/working.js';
import type { EntityData, Model, ReadonlyModel } from '../model/types.js';
import { deepFreeze, snapshotOf } from './editing.js';

const PLACES = {
  initial: new InitialPaths([]),
  reservedKeys: new Set<string>(),
  dictionaryFolders: [],
};

/** A working state over `model`, deep-frozen first, as an `execute` starts it. */
export function workingOf(model: Model): Working {
  deepFreeze(model);
  return new Working(model, PLACES);
}

const present = (cells: readonly (Item | undefined)[]) => {
  const out: Item[] = [];
  for (const item of cells) if (item) out.push(item);
  return out;
};

/** The model the working state holds now (its holes left out). */
export function modelOf(working: Working): Model {
  return {
    ...(working.start as Model),
    entities: present(working.cells('entities')) as Model['entities'],
    relationships: present(
      working.cells('relationships'),
    ) as Model['relationships'],
    subtypes: present(working.cells('subtypes')) as Model['subtypes'],
  };
}

/** The data of the entity `id` the working state holds now. */
export function entityNow(working: Working, id: string): EntityData {
  const at = working.positions('entities', id);
  return working.item<EntityData>('entities', at[0]!).data as EntityData;
}

export interface Pass {
  readonly working: Working;
  readonly result: PhaseResult;
  /** The model at the start of the sub-command, as plain data. */
  readonly before: Model;
  /** The model after the handler's changes, before the phase, as plain data. */
  readonly edited: Model;
  /** The marks the sub-command raised. */
  readonly marks: readonly string[];
}

/**
 * One sub-command on `working`: `edit` makes the handler's changes and
 * marks, then the phase runs. The start model must be the same afterwards.
 */
export function pass(
  working: Working,
  edit: (working: Working) => void = () => {},
  options: PhaseOptions = {},
): Pass {
  const start = snapshotOf(working.start);
  working.beginSubCommand();
  const before = snapshotOf(modelOf(working));
  edit(working);
  const edited = snapshotOf(modelOf(working));
  const marks = [...working.marks()];
  const result = runPhase(working, options);
  if (JSON.stringify(snapshotOf(working.start)) !== JSON.stringify(start)) {
    throw new Error('the start model changed');
  }
  return { working, result, before, edited, marks };
}

/**
 * The entities of `ids` that change when reconciled once more, with the
 * start facts and rolenames of the sub-command (FR-04: after a phase ends
 * without refusal, nothing it reached changes).
 */
export function notFixed(working: Working, ids: readonly string[]): string[] {
  const out: string[] = [];
  const start = phaseStart(working);
  const roots = new Roots(working);
  for (const id of ids) {
    const at = working.positions('entities', id);
    if (at.length !== 1) continue;
    const result = reconcile({
      world: working,
      start,
      roots,
      entity: at[0]!,
      rolenames: working.rolenames(),
    });
    if (!result.ok || result.change) out.push(id);
  }
  return out;
}

/** Every entity of the model the working state holds, by id. */
export function entityIds(model: ReadonlyModel): string[] {
  const out: string[] = [];
  for (const item of model.entities) {
    const id = (item?.data as { id?: unknown } | undefined)?.id;
    if (typeof id === 'string') out.push(id);
  }
  return out;
}
