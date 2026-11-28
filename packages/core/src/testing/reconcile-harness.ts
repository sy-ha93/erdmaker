import { InitialPaths } from '../command/paths.js';
import {
  type LinkRolenames,
  reconcile,
  type ReconcileResult,
  type ReconcileStart,
} from '../command/sync/reconcile.js';
import { Roots } from '../command/sync/roots.js';
import { Working } from '../command/working.js';
import type { Model, ReadonlyModel } from '../model/types.js';
import { deepFreeze } from './editing.js';

const PLACES = {
  initial: new InitialPaths([]),
  reservedKeys: new Set<string>(),
  dictionaryFolders: [],
};

/** A working state over `model`, as the world a reconcile reads. */
export const worldOf = (model: ReadonlyModel): Working =>
  new Working(model, PLACES);

/**
 * The start facts of a reconcile of `model`, read from `start` (the model
 * at the start of the sub-command) through a working state of its own.
 */
export function startOf(
  model: ReadonlyModel,
  start: ReadonlyModel,
): ReconcileStart {
  const then = worldOf(start);
  return {
    originsAtStart: (entity, id) => {
      const entityId = (model.entities[entity]?.data as { id?: unknown })?.id;
      if (typeof entityId !== 'string') return undefined;
      const at = then.positions('entities', entityId);
      if (at.length !== 1) return undefined;
      const attributes = (
        then.item('entities', at[0]!).data as {
          attributes?: unknown;
        }
      ).attributes;
      if (!Array.isArray(attributes)) return undefined;
      for (const attribute of attributes) {
        if ((attribute as { id?: unknown } | null)?.id === id) {
          return (attribute as { migratedFrom?: unknown }).migratedFrom;
        }
      }
      return undefined;
    },
    identifyingAtStart: (link) => {
      const links = then.linksWithId(link);
      return links.length === 1 && links[0]!.identifying;
    },
  };
}

export interface Run {
  readonly result: ReconcileResult;
  /** The model with E's change put in; the same model when nothing changed or refused. */
  readonly model: Model;
}

/**
 * `reconcile` of the entity `entityId` of `model` (deep-frozen first), its
 * start facts from `start` (`model` when not given), and the model with the
 * change put in.
 */
export function runReconcile(
  model: Model,
  entityId: string,
  options: { start?: Model; rolenames?: readonly LinkRolenames[] } = {},
): Run {
  deepFreeze(model);
  const world = worldOf(model);
  const at = world.positions('entities', entityId);
  if (at.length !== 1) throw new Error(`no one entity ${entityId}`);
  const result = reconcile({
    world,
    start: startOf(model, options.start ?? model),
    roots: new Roots(world),
    entity: at[0]!,
    ...(options.rolenames ? { rolenames: options.rolenames } : {}),
  });
  if (!result.ok || !result.change) return { result, model };
  const entities = [...model.entities];
  const old = entities[at[0]!]!;
  const data: Record<string, unknown> = {
    ...old.data,
    attributes: result.change.attributes,
  };
  if (result.change.keys === undefined) delete data.keys;
  else data.keys = result.change.keys;
  entities[at[0]!] = { file: old.file, data: data as never };
  return { result, model: { ...model, entities } };
}
