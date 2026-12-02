import type { ReadonlyModel } from '@erdmaker/core';
import { scopeMark, type Entity } from '../../view/names';
import { keyMarks } from '../../view/panel';
import { physicalTypeText, typeText } from '../../view/types';
import { useApp } from '../store-context';

/**
 * The attribute table (FR-15): every attribute in file order, whatever the
 * names setting and the level.
 */
export function AttrTable({
  model,
  entity,
}: {
  model: ReadonlyModel;
  entity: Entity;
}) {
  const highlighted = useApp((state) => state.selection?.attribute);
  return (
    <table className="attr-table" data-testid="attr-table">
      <thead>
        <tr>
          <th scope="col">키</th>
          <th scope="col">논리명</th>
          <th scope="col">물리명</th>
          <th scope="col">타입</th>
          <th scope="col">NULL</th>
          <th scope="col">정의</th>
        </tr>
      </thead>
      <tbody>
        {entity.attributes.map((attribute) => {
          // An attribute without its own scope takes the entity's (format v0).
          const scope = attribute.scope ?? entity.scope;
          const mark = scopeMark(scope);
          const physical =
            attribute.physical?.name ??
            (scope === 'logical' ? '' : attribute.id);
          const second = physicalTypeText(model, attribute);
          return (
            <tr
              key={attribute.id}
              data-testid={`attr-row-${attribute.id}`}
              data-highlighted={highlighted === attribute.id}
            >
              <td className="attr-key">{keyMarks(entity, attribute)}</td>
              <td>
                {attribute.name}
                {mark !== undefined && (
                  <span className="scope-mark">{mark}</span>
                )}
              </td>
              <td className="mono">{physical}</td>
              <td className="attr-type">
                <span className="attr-type-logical">
                  {typeText(model, attribute, 'logical')}
                </span>
                {second !== undefined && (
                  <span className="attr-type-physical mono">{second}</span>
                )}
              </td>
              <td>{attribute.nullable === false ? 'N' : ''}</td>
              <td className="attr-definition">{attribute.definition ?? ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
