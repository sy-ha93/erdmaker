import type { ReadonlyModel } from '@erdmaker/core';

type Created = {
  type: string;
  id?: string;
  name?: string;
  parent?: string;
  child?: string;
  commands?: readonly unknown[];
};

/** The names a person knows of what a proposal changes (U-16): in the model, else in the commands that make it. */
export function proposedName(
  model: ReadonlyModel,
  commands: readonly unknown[],
  kind: string,
  id: string,
): string | undefined {
  const made: Created[] = [];
  const collect = (list: readonly unknown[]) => {
    for (const command of list as readonly Created[]) {
      if (command.commands !== undefined) collect(command.commands);
      else made.push(command);
    }
  };
  collect(commands);
  const madeOf = (type: string, id: string) =>
    made.find((one) => one.type === `${type}.create` && one.id === id);
  const entity = (id: string): string =>
    model.entities.find(({ data }) => data.id === id)?.data.name ??
    madeOf('entity', id)?.name ??
    id;
  switch (kind) {
    case 'entity':
      return entity(id);
    case 'subjectArea':
      return (
        model.subjectAreas.find(({ data }) => data.id === id)?.data.name ??
        madeOf('subjectArea', id)?.name
      );
    case 'relationship': {
      const link =
        model.relationships.find(({ data }) => data.id === id)?.data ??
        madeOf('relationship', id);
      return link?.parent === undefined || link.child === undefined
        ? undefined
        : `${entity(link.parent)} → ${entity(link.child)}`;
    }
    default:
      return undefined;
  }
}
