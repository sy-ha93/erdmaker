import type { AppState, Relating } from '../state/store';
import { entityName } from '../view/names';
import {
  commonScope,
  createRelationshipCommand,
  hasPrimaryKey,
  kindCommand,
  relationshipOf,
  rolenameAsks,
  splitCommand,
  type RelationshipKind,
  type Rolenames,
} from '../view/relationship-edit';

/**
 * Makes the relationship of `relating`, or gives the one of its `id` that
 * kind (or splits its merged attribute), and chooses it. Call it within the user's event (FR-05).
 */
export async function runRelating(
  state: AppState,
  relating: Relating,
  rolenames?: Rolenames,
): Promise<boolean> {
  const { parent, child, kind, id, split } = relating;
  const model = state.loaded?.model;
  const before = relationshipOf(model, id ?? null);
  const command =
    before === undefined
      ? createRelationshipCommand(
          parent,
          child,
          rolenames,
          (model && commonScope(model, parent, child)) ?? 'both',
        )
      : split !== undefined
        ? splitCommand(before.id, rolenames ?? {})
        : kindCommand(before, kind, rolenames);
  if (command === null) return true;
  const result = await state.execute(command);
  if (!result.ok) return false;
  const made = id ?? result.id;
  if (made !== undefined) state.selectRelationship(made);
  if (before === undefined && result.id !== undefined) {
    // Over the same key only: one over another key gives columns of its own.
    const primary = model?.entities
      .find(({ data }) => data.id === parent)
      ?.data.keys?.find((key) => key.kind === 'primary')?.id;
    const shares = model?.relationships.some(
      ({ data }) =>
        data.parent === parent &&
        data.child === child &&
        data.kind !== 'many-to-many' &&
        (data.parentKey === undefined || data.parentKey === primary),
    );
    if (shares) {
      state.tell(
        '이미 있는 관계와 외래 키를 함께 씁니다. 나누려면 관계 폼의 "따로 두기"를 누르세요',
      );
    }
  }
  return true;
}

/**
 * Draws a relationship from `parent` to `child` (F11): at once, or through
 * the rolename dialog when the child has the name of a key attribute already.
 */
export function relate(state: AppState, parent: string, child: string): void {
  const model = state.loaded?.model;
  if (model === undefined) return;
  if (!hasPrimaryKey(model, parent)) {
    const entity = model.entities.find((item) => item.data.id === parent)?.data;
    const name =
      entity === undefined ? parent : entityName(entity, state.names);
    state.refuse(`"${name}"에 PK가 없어 관계를 만들 수 없습니다`);
    return;
  }
  if (commonScope(model, parent, child) === null) {
    state.refuse(
      '논리에만 있는 엔터티와 물리에만 있는 엔터티는 이을 수 없습니다',
    );
    return;
  }
  const relating: Relating = { parent, child, kind: 'non-identifying' };
  if (rolenameAsks(model, relating).length > 0) state.askRolenames(relating);
  else void runRelating(state, relating);
}

/** Changes the relationship's kind; one that was many-to-many migrates anew and may need rolenames. */
export function changeKind(
  state: AppState,
  id: string,
  kind: RelationshipKind,
): void {
  const model = state.loaded?.model;
  const data = relationshipOf(model, id);
  if (model === undefined || data === undefined) return;
  if (data.kind === 'many-to-many' && kind !== 'many-to-many') {
    const relating: Relating = {
      parent: data.parent,
      child: data.child,
      kind,
      id,
    };
    if (rolenameAsks(model, relating).length > 0) {
      state.askRolenames(relating);
      return;
    }
  }
  const command = kindCommand(data, kind);
  if (command !== null) void state.execute(command);
}
