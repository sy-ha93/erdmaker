import type { Editor } from '../command/types.js';
import type { ReadonlyModel } from '../model/types.js';

/** A small generator of its own, so that a seed gives the same run. */
export const random = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
};

/**
 * Tries `count` random changes of tables, columns, keys and foreign keys
 * and gives how many the editor took. `names` also changes names, defaults
 * and comments; a change `accept` refuses is undone.
 */
export function changeAtRandom(
  editor: Editor,
  seed: number,
  count: number,
  names = false,
  accept: (model: ReadonlyModel) => boolean = () => true,
): number {
  const pick = random(seed * 7919);
  const one = <T>(list: readonly T[]) => list[pick(list.length)];
  let done = 0;
  for (let n = 0; n < count; n += 1) {
    const table = one(editor.model.entities)!.data;
    const other = one(editor.model.entities)!.data;
    const column = one(table.attributes);
    const second = one(table.attributes);
    const link = one(editor.model.relationships);
    const primary = table.keys?.find((key) => key.kind === 'primary');
    const key = one(table.keys ?? []);
    const at = column && { entity: table.id, id: column.id };
    const commands: unknown[] = [
      {
        type: 'attribute.create',
        entity: table.id,
        name: `new_${n}`,
        dataType: { base: 'integer' },
        physical: { name: `new_${n}` },
      },
      at && { type: 'attribute.delete', ...at },
      at && {
        type: 'attribute.update',
        ...at,
        set: { type: { base: 'string', length: 77 } },
        unset: ['physical.types', 'default'],
      },
      at && {
        type: 'attribute.update',
        ...at,
        set: { nullable: column.nullable !== false ? false : true },
      },
      column && {
        type: 'key.create',
        entity: table.id,
        kind: one(['alternate', 'inversion']),
        attributes: [column.id],
        physical: { name: `key_${n}` },
      },
      column &&
        primary && {
          type: 'key.update',
          entity: table.id,
          id: primary.id,
          set: { attributes: [column.id] },
        },
      {
        type: 'relationship.create',
        kind: one(['identifying', 'non-identifying']),
        parent: other.id,
        child: table.id,
        physical: { name: `fk_${n}` },
      },
      link && { type: 'relationship.delete', id: link.data.id },
      link && {
        type: 'relationship.delete',
        id: link.data.id,
        keepAttributes: true,
      },
      n % 10 === 0 && { type: 'entity.delete', id: table.id },
      ...(names
        ? [
            at && {
              type: 'attribute.update',
              ...at,
              set: { physical: { ...column.physical, name: `renamed_${n}` } },
            },
            // Two columns change names with each other.
            at &&
              second &&
              second !== column && {
                type: 'batch',
                commands: (
                  [
                    [column, `swap_${n}`],
                    [second, column.physical?.name ?? column.id],
                    [column, second.physical?.name ?? second.id],
                  ] as const
                ).map(([{ id, physical: own }, name]) => ({
                  type: 'attribute.update',
                  entity: table.id,
                  id,
                  set: { physical: { ...own, name } },
                })),
              },
            n % 3 === 0 && {
              type: 'entity.update',
              id: table.id,
              set: {
                physical: { ...table.physical, name: `table_${n}` },
                name: `표 ${n}`,
              },
            },
            at && {
              type: 'attribute.update',
              ...at,
              set: { name: `이름 ${n}` },
            },
            // A date does not become a number.
            at &&
              ['integer', 'decimal'].includes(column.type?.base ?? '') && {
                type: 'attribute.update',
                ...at,
                set: { type: { base: 'integer' }, default: n },
                unset: ['physical.types'],
              },
            key && {
              type: 'key.update',
              entity: table.id,
              id: key.id,
              set: { physical: { ...key.physical, name: `named_${n}` } },
            },
          ]
        : []),
    ];
    const command = one(commands);
    if (!command || !editor.execute(command).ok) continue;
    if (accept(editor.model)) done += 1;
    else editor.undo();
  }
  return done;
}
