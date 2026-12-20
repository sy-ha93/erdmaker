import { useApp } from '../store-context';
import { AttrForm } from './AttrForm';
import { AttrTable } from './AttrTable';
import { EntityForm } from './EntityForm';
import { KeyList } from './KeyList';
import { RelationshipList } from './RelationshipList';

/**
 * The attributes tab (FR-15, F10 FR-13·14): the chosen entity's form, its
 * attribute table, the chosen attribute's form, its keys and relationships.
 */
export function AttributesTab() {
  const model = useApp((state) => state.loaded?.model);
  const chosen = useApp((state) => state.selection);
  const entity = model?.entities.find(
    (item) => item.data.id === chosen?.entity,
  )?.data;
  if (model === undefined || entity === undefined) {
    return (
      <p className="panel-empty" data-testid="entity-empty">
        엔터티를 고르면 속성이 보인다
      </p>
    );
  }
  const attribute = entity.attributes.find(
    (item) => item.id === chosen?.attribute,
  );
  return (
    <div className="entity-detail">
      <EntityForm key={`form/${entity.id}`} model={model} entity={entity} />
      <AttrTable key={`table/${entity.id}`} model={model} entity={entity} />
      {attribute !== undefined && (
        <AttrForm
          key={`attr/${entity.id}/${attribute.id}`}
          model={model}
          entity={entity}
          attribute={attribute}
        />
      )}
      <KeyList entity={entity} />
      <RelationshipList model={model} entity={entity.id} />
    </div>
  );
}
