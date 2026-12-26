import { endModel } from '../command/changes.js';
import { InitialPaths, pathKeys } from '../command/paths.js';
import { runPhase } from '../command/sync/phase.js';
import { Working } from '../command/working.js';
import { same } from '../diff/diff.js';
import type { Model, ReadonlyModel } from '../model/types.js';

interface Link {
  id: string;
  parent: string;
  child: string;
  data: unknown;
}

function linksOf(model: ReadonlyModel): Link[] {
  return [
    ...model.relationships.map(({ data }) => ({
      id: data.id,
      parent: data.parent,
      child: data.child,
      data,
    })),
    ...model.subtypes.flatMap(({ data }) =>
      data.members.map((member) => ({
        id: member.id,
        parent: data.supertype,
        child: member.entity,
        data: member,
      })),
    ),
  ];
}

const byId = (model: ReadonlyModel) => ({
  entities: new Map<string, unknown>(
    model.entities.map(({ data }) => [data.id, data]),
  ),
  links: new Map(linksOf(model).map((link) => [link.id, link])),
});

/**
 * The model with the attributes its relationships make brought in line with
 * their parents, by the rules an edit follows: one version may have changed
 * the parent's key and the other the child. A relationship that is, with both
 * its ends, as one of the `versions` has it is left alone, right or wrong.
 * The model as it is when it cannot be done: `validateModel` tells why.
 */
export function followParents(
  model: Model,
  versions: readonly ReadonlyModel[],
): Model {
  const known = versions.map(byId);
  const now = byId(model);
  const children = new Set<string>();
  for (const link of linksOf(model)) {
    const asBefore = known.some(({ entities, links }) => {
      const other = links.get(link.id);
      return (
        other !== undefined &&
        same(other, link) &&
        [link.parent, link.child].every((id) =>
          same(entities.get(id), now.entities.get(id)),
        )
      );
    });
    if (!asBefore) children.add(link.child);
  }
  if (children.size === 0) return model;
  try {
    const working = new Working(model, {
      initial: new InitialPaths([]),
      reservedKeys: pathKeys([]),
      dictionaryFolders: [],
    });
    working.beginSubCommand();
    for (const id of children) working.mark(id);
    return runPhase(working).ok ? (endModel(working).model as Model) : model;
  } catch {
    return model;
  }
}
