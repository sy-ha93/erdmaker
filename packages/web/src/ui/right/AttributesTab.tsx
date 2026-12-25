import { relationshipOf } from '../../view/relationship-edit';
import { useApp } from '../store-context';
import { AttrForm } from './AttrForm';
import { AttrTable } from './AttrTable';
import { EntityDetails, EntityForm } from './EntityForm';
import { KeyList } from './KeyList';
import { RelationshipForm } from './RelationshipForm';
import { RelationshipList } from './RelationshipList';

/**
 * The attributes tab (FR-15, F10 FR-13·14): the chosen entity's form, its
 * attribute table, the chosen attribute's form, its keys and relationships;
 * or the chosen relationship's form (F11).
 */
export function AttributesTab() {
  const model = useApp((state) => state.loaded?.model);
  const chosen = useApp((state) => state.selection);
  const entity = model?.entities.find(
    (item) => item.data.id === chosen?.entity,
  )?.data;
  const chosenRelationship = useApp((state) => state.relationship);
  const relationship = relationshipOf(model, chosenRelationship);
  if (model !== undefined && relationship !== undefined) {
    return (
      <div className="entity-detail">
        <RelationshipForm
          key={relationship.id}
          model={model}
          relationship={relationship}
        />
      </div>
    );
  }
  if (model === undefined || entity === undefined) {
    return (
      <p className="panel-empty" data-testid="entity-empty">
        {chosen === null && chosenRelationship === null
          ? '엔터티를 고르면 속성이 보입니다'
          : // Only the comparison draws what the model does not have (F14).
            '지금 모델에 없는 것입니다. 바뀐 내용은 왼쪽 "변경 내역" 탭에 있습니다'}
      </p>
    );
  }
  const attribute = entity.attributes.find(
    (item) => item.id === chosen?.attribute,
  );
  return (
    <div className="entity-detail">
      <EntityForm key={`form/${entity.id}`} entity={entity} />
      <AttrTable key={`table/${entity.id}`} model={model} entity={entity} />
      {attribute !== undefined && (
        <AttrForm
          key={`attr/${entity.id}/${attribute.id}`}
          model={model}
          entity={entity}
          attribute={attribute}
        />
      )}
      <KeyList key={`keys/${entity.id}`} entity={entity} />
      <RelationshipList model={model} entity={entity.id} />
      <EntityDetails
        key={`details/${entity.id}`}
        model={model}
        entity={entity}
      />
    </div>
  );
}
