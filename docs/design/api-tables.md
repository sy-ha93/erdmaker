# API 필드 표 (생성물)

`node scripts/api-tables.mjs`가 빌드된 스키마에서 만든다. 손으로 고치지 않는다. 동작 설명은 [api.md](./api.md)에 있다.

## 1. 코어 명령 37종

명령은 `{ "type": "<종류>", ...필드 }`인 JSON이다. `set`은 바꿀 필드, `unset`은 지울 선택 필드다.

### `entity.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | id |
| `definition` |  | string |
| `note` |  | string |
| `scope` |  | scope |
| `nameSource` |  | "manual" / "comment" / "dictionary" / "inferred" |
| `physical` |  | { name, schema } |
| `ext` |  | ext |
| `subjectArea` |  | id |

### `entity.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { name, definition, note, scope, nameSource, physical, ext } |
| `unset` |  | "definition" / "note" / "scope" / "nameSource" / "physical" / "physical.name" / "physical.schema" / "ext" 목록 |

### `entity.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `attribute.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `name` | 필수 | string |
| `id` |  | id |
| `definition` |  | string |
| `note` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `term` |  | id |
| `domain` |  | id |
| `dataType` |  | dataType |
| `nullable` |  | boolean |
| `default` |  | defaultValue |
| `validValues` |  | validValues |
| `physical` |  | { name, types } |
| `nameSource` |  | "manual" / "comment" / "dictionary" / "inferred" |
| `ext` |  | ext |
| `before` |  | id |

### `attribute.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |
| `set` |  | { name, definition, note, scope, term, domain, type, nullable, default, validValues, physical, nameSource, ext } |
| `unset` |  | "definition" / "note" / "scope" / "term" / "domain" / "type" / "nullable" / "default" / "validValues" / "physical" / "physical.name" / "physical.types" / "nameSource" / "ext" 목록 |

### `attribute.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |

### `attribute.move`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |
| `before` |  | id |

### `key.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `kind` | 필수 | "primary" / "alternate" / "inversion" |
| `attributes` | 필수 | id 목록 |
| `id` |  | id |
| `name` |  | string |
| `scope` |  | scope |
| `physical` |  | { name } |
| `ext` |  | ext |
| `before` |  | id |

### `key.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |
| `set` |  | { kind, name, attributes, scope, physical, ext } |
| `unset` |  | "name" / "scope" / "physical" / "physical.name" / "ext" 목록 |

### `key.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |

### `key.move`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | id |
| `id` | 필수 | id |
| `before` |  | id |

### `subjectArea.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | id |
| `definition` |  | string |
| `group` |  | id |
| `order` |  | integer |
| `entities` |  | id 목록 |
| `ext` |  | ext |

### `subjectArea.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { name, definition, group, order, ext } |
| `unset` |  | "definition" / "group" / "order" / "ext" 목록 |

### `subjectArea.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `subjectArea.addEntities`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `entities` | 필수 | id 목록 |

### `subjectArea.removeEntities`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `entities` | 필수 | id 목록 |

### `relationship.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `kind` | 필수 | "identifying" / "non-identifying" / "many-to-many" |
| `parent` | 필수 | id |
| `child` | 필수 | id |
| `id` |  | id |
| `name` |  | string |
| `definition` |  | string |
| `verbPhrase` |  | { parentToChild, childToParent } |
| `cardinality` |  | { parent, child, count } |
| `parentKey` |  | id |
| `referentialIntegrity` |  | { parentInsert, parentUpdate, parentDelete, childInsert, childUpdate, childDelete } |
| `resolvedBy` |  | id |
| `scope` |  | scope |
| `physical` |  | { name } |
| `ext` |  | ext |
| `rolenames` |  | object |
| `adopt` |  | object |

### `relationship.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { kind, name, definition, verbPhrase, cardinality, parentKey, referentialIntegrity, resolvedBy, scope, physical, ext } |
| `unset` |  | "name" / "definition" / "verbPhrase" / "cardinality" / "parentKey" / "referentialIntegrity" / "resolvedBy" / "scope" / "physical" / "physical.name" / "ext" 목록 |
| `clearRolenames` |  | id 목록 |
| `rolenames` |  | object |
| `resync` |  | true |

### `relationship.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `keepAttributes` |  | true |

### `subtype.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `supertype` | 필수 | id |
| `members` | 필수 | { entity, id, discriminatorValue } 목록 |
| `id` |  | id |
| `discriminator` |  | id |
| `completeness` |  | "complete" / "incomplete" |
| `exclusivity` |  | "exclusive" / "inclusive" |
| `definition` |  | string |
| `scope` |  | scope |
| `ext` |  | ext |

### `subtype.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { discriminator, completeness, exclusivity, definition, scope, ext } |
| `unset` |  | "discriminator" / "completeness" / "exclusivity" / "definition" / "scope" / "ext" 목록 |

### `subtype.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `subtype.addMember`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subtype` | 필수 | id |
| `entity` | 필수 | id |
| `id` |  | id |
| `discriminatorValue` |  | string / number / boolean |
| `before` |  | id |

### `subtype.updateMember`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subtype` | 필수 | id |
| `id` | 필수 | id |
| `set` |  | { discriminatorValue } |
| `unset` |  | "discriminatorValue" 목록 |
| `resync` |  | true |

### `subtype.removeMember`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subtype` | 필수 | id |
| `id` | 필수 | id |

### `word.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | id |
| `englishName` |  | string |
| `abbreviation` |  | string |
| `definition` |  | string |
| `classifier` |  | boolean |
| `synonyms` |  | string 목록 |
| `forbiddenWords` |  | string 목록 |
| `ext` |  | ext |
| `file` |  | string |

### `word.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { name, englishName, abbreviation, definition, classifier, synonyms, forbiddenWords, ext } |
| `unset` |  | "englishName" / "abbreviation" / "definition" / "classifier" / "synonyms" / "forbiddenWords" / "ext" 목록 |

### `word.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `term.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | id |
| `words` |  | id 목록 |
| `physicalName` |  | string |
| `domain` |  | id |
| `definition` |  | string |
| `synonyms` |  | string 목록 |
| `ext` |  | ext |
| `file` |  | string |

### `term.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { name, words, physicalName, domain, definition, synonyms, ext } |
| `unset` |  | "words" / "physicalName" / "domain" / "definition" / "synonyms" / "ext" 목록 |

### `term.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `domain.create`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `dataType` | 필수 | dataType |
| `id` |  | id |
| `category` |  | string |
| `physicalTypes` |  | physicalTypes |
| `validValues` |  | validValues |
| `default` |  | defaultValue |
| `definition` |  | string |
| `ext` |  | ext |
| `file` |  | string |

### `domain.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |
| `set` |  | { name, category, type, physicalTypes, validValues, default, definition, ext } |
| `unset` |  | "category" / "physicalTypes" / "validValues" / "default" / "definition" / "ext" 목록 |

### `domain.delete`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | id |

### `layout.placeNodes`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subjectArea` |  | id |
| `nodes` | 필수 | object |
| `resetEdges` |  | true |

### `layout.update`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subjectArea` |  | id |
| `set` |  | { display } |
| `unset` |  | "display" / "display.level" / "display.names" 목록 |

### `batch`

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `commands` | 필수 | object 목록 |

## 2. MCP 도구 29개

공통 봉투: `model`(모델이 여럿일 때 폴더), `changeset`(변경안 ID). 편집 도구는 `newChangeset`, `title`, `description`도 받는다. 아래 표에서는 뺐다. 따옴표 글은 서버가 에이전트에게 주는 설명 그대로다.

### `list_entities`

> Lists the entities of a model in id order: id, logical name, physical (table) name, schema, scope and the number of attributes. Give subjectArea to list only that subject area. Pages with limit and cursor. Writes nothing. Call get_entity for the whole of one entity.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subjectArea` |  | string |
| `limit` |  | integer |
| `cursor` |  | string |

### `get_entity`

> Gives one entity as its file holds it (attributes, keys, physical names), with its file, the relationships it is parent or child of, the subtypes it is supertype or member of, and the subject areas it is in. Writes nothing. Find ids with list_entities or search_model.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | string |

### `search_model`

> Finds entities, attributes, relationships, subject areas and dictionary words, terms and domains whose id, name, physical name or definition holds the query (after NFKC and lower case). Exact matches of id or name come first. Pages with limit and cursor. Writes nothing. Call get_entity or lookup_term next.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `query` | 필수 | string |
| `kinds` |  | "entity" / "attribute" / "relationship" / "subjectArea" / "word" / "term" / "domain" 목록 |
| `limit` |  | integer |
| `cursor` |  | string |

### `get_subject_area`

> Without subjectArea, lists the area groups and every subject area (the tabs of the diagram). With subjectArea, gives that subject area, whether it has a layout, and rows of its entities (paged), with ids it names that the model lacks. Writes nothing.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `subjectArea` |  | string |
| `limit` |  | integer |
| `cursor` |  | string |

### `lookup_term`

> Looks a logical name up in the standard dictionary: whether it is a term, or how it splits into dictionary words, with candidate physical names and domains (and the data of those domains). Writes nothing. Use the answer for the physical name and domain of add_attribute or create_entity.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `term` |  | string |

### `create_entity`

> Makes an entity, with attributes (mark primaryKey on those of the primary key). With auto-apply off it does not change the model files: it adds core commands to the open pending changeset of the model (or a new one) and returns it. Call apply_changeset to write it, then validate_model.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | string |
| `definition` |  | string |
| `note` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `nameSource` |  | "manual" / "comment" / "dictionary" / "inferred" |
| `physical` |  | { name, schema } |
| `ext` |  | object |
| `subjectArea` |  | string |
| `attributes` |  | { name, id, definition, note, scope, term, domain, dataType, nullable, default, validValues, physical, nameSource, ext, primaryKey } 목록 |

### `add_attribute`

> Adds an attribute to an entity, at the end or before another; primaryKey also puts it in the primary key. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it, then validate_model.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | string |
| `name` | 필수 | string |
| `id` |  | string |
| `definition` |  | string |
| `note` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `term` |  | string |
| `domain` |  | string |
| `dataType` |  | { base, length, precision, scale } |
| `nullable` |  | boolean |
| `default` |  | string / number / boolean / { expression } |
| `validValues` |  | { value, meaning } 목록 |
| `physical` |  | { name, types } |
| `nameSource` |  | "manual" / "comment" / "dictionary" / "inferred" |
| `ext` |  | object |
| `before` |  | string |
| `primaryKey` |  | boolean |

### `create_relationship`

> Relates a parent entity to a child entity (identifying, non-identifying or many-to-many); the key of the parent migrates to the child. A refusal that needs rolenames says which. With auto-apply off it does not change the model files: it adds a core command to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `kind` | 필수 | "identifying" / "non-identifying" / "many-to-many" |
| `parent` | 필수 | string |
| `child` | 필수 | string |
| `id` |  | string |
| `name` |  | string |
| `definition` |  | string |
| `verbPhrase` |  | { parentToChild, childToParent } |
| `cardinality` |  | { parent, child, count } |
| `parentKey` |  | string |
| `referentialIntegrity` |  | { parentInsert, parentUpdate, parentDelete, childInsert, childUpdate, childDelete } |
| `resolvedBy` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `physical` |  | { name } |
| `ext` |  | object |
| `rolenames` |  | object |
| `adopt` |  | object |

### `rename`

> Changes the logical name, the physical name, or both, of an entity, attribute, key, relationship or subject area (a subject area has no physical name). Ids and file names never change. With auto-apply off it does not change the model files: it adds a core command to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `kind` | 필수 | "entity" / "attribute" / "key" / "relationship" / "subjectArea" |
| `id` | 필수 | string |
| `entity` |  | string |
| `name` |  | string |
| `physicalName` |  | string |

### `update_entity`

> Changes fields of an entity with set and clears optional ones with unset: names, definition, note, scope, table name and schema. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { name, definition, note, scope, nameSource, physical, ext } |
| `unset` |  | "definition" / "note" / "scope" / "nameSource" / "physical" / "physical.name" / "physical.schema" / "ext" 목록 |

### `update_attribute`

> Changes an attribute with set and unset (type, domain, nullable, default, names, definition and so on), puts it in or takes it out of the primary key, or moves it before another. Changing the type or domain drops the DBMS types (physical.types) made for the old one, which may hold AUTO_INCREMENT, COLLATE and the like, unless the call sets them too. A key change is carried to the children. An attribute migrated from a parent takes its name and type from there: change the parent, or the rolename with update_relationship. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | string |
| `id` | 필수 | string |
| `set` |  | { name, definition, note, scope, term, domain, type, nullable, default, validValues, physical, nameSource, ext } |
| `unset` |  | "definition" / "note" / "scope" / "term" / "domain" / "type" / "nullable" / "default" / "validValues" / "physical" / "physical.name" / "physical.types" / "nameSource" / "ext" 목록 |
| `primaryKey` |  | boolean |
| `before` |  | string |

### `update_relationship`

> Changes a relationship: kind, cardinality, the parent key it refers to, referential actions, names and rolenames. The migrated attributes of the child follow. To change its parent or child, delete it and create another. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { kind, name, definition, verbPhrase, cardinality, parentKey, referentialIntegrity, resolvedBy, scope, physical, ext } |
| `unset` |  | "name" / "definition" / "verbPhrase" / "cardinality" / "parentKey" / "referentialIntegrity" / "resolvedBy" / "scope" / "physical" / "physical.name" / "ext" 목록 |
| `clearRolenames` |  | string 목록 |
| `rolenames` |  | object |
| `resync` |  | true |

### `create_key`

> Adds a primary key, an alternate (unique) key or an inversion entry (index) to an entity, on attributes it has. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | string |
| `kind` | 필수 | "primary" / "alternate" / "inversion" |
| `attributes` | 필수 | string 목록 |
| `id` |  | string |
| `name` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `physical` |  | { name } |
| `ext` |  | object |
| `before` |  | string |

### `update_key`

> Changes a key or index: its kind, attributes and their order, and names. A change of a key that relationships refer to is carried to the children. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `entity` | 필수 | string |
| `id` | 필수 | string |
| `set` |  | { kind, name, attributes, scope, physical, ext } |
| `unset` |  | "name" / "scope" / "physical" / "physical.name" / "ext" 목록 |

### `create_subject_area`

> Makes a subject area (a tab of the diagram), with entities of the model in it. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | string |
| `definition` |  | string |
| `group` |  | string |
| `order` |  | integer |
| `entities` |  | string 목록 |
| `ext` |  | object |

### `update_subject_area`

> Changes the name, definition, group or order of a subject area, and puts entities in it or takes them out. No entity is deleted. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { name, definition, group, order, ext } |
| `unset` |  | "definition" / "group" / "order" / "ext" 목록 |
| `addEntities` |  | string 목록 |
| `removeEntities` |  | string 목록 |

### `create_subtype`

> Makes a subtype cluster: a supertype entity and its subtype entities, to which its primary key migrates. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `supertype` | 필수 | string |
| `members` | 필수 | { entity, id, discriminatorValue } 목록 |
| `id` |  | string |
| `discriminator` |  | string |
| `completeness` |  | "complete" / "incomplete" |
| `exclusivity` |  | "exclusive" / "inclusive" |
| `definition` |  | string |
| `scope` |  | "both" / "logical" / "physical" |
| `ext` |  | object |

### `update_subtype`

> Changes a subtype cluster (discriminator, completeness, exclusivity), and adds or removes member entities. Removing a member takes the migrated key out of its entity, and removing the last one deletes the cluster. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { discriminator, completeness, exclusivity, definition, scope, ext } |
| `unset` |  | "discriminator" / "completeness" / "exclusivity" / "definition" / "scope" / "ext" 목록 |
| `addMembers` |  | { entity, id, discriminatorValue } 목록 |
| `removeMembers` |  | string 목록 |

### `create_word`

> Adds a word with its abbreviation to the standard dictionary. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | string |
| `englishName` |  | string |
| `abbreviation` |  | string |
| `definition` |  | string |
| `classifier` |  | boolean |
| `synonyms` |  | string 목록 |
| `forbiddenWords` |  | string 목록 |
| `ext` |  | object |
| `file` |  | string |

### `update_word`

> Changes a word of the standard dictionary. Attributes already named keep their names. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { name, englishName, abbreviation, definition, classifier, synonyms, forbiddenWords, ext } |
| `unset` |  | "englishName" / "abbreviation" / "definition" / "classifier" / "synonyms" / "forbiddenWords" / "ext" 목록 |

### `create_term`

> Adds a term, made of dictionary words, with its physical name and domain to the standard dictionary. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `id` |  | string |
| `words` |  | string 목록 |
| `physicalName` |  | string |
| `domain` |  | string |
| `definition` |  | string |
| `synonyms` |  | string 목록 |
| `ext` |  | object |
| `file` |  | string |

### `update_term`

> Changes a term of the standard dictionary. Attributes that follow it keep the names they have. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { name, words, physicalName, domain, definition, synonyms, ext } |
| `unset` |  | "words" / "physicalName" / "domain" / "definition" / "synonyms" / "ext" 목록 |

### `create_domain`

> Adds a domain (a named data type) to the standard dictionary. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `name` | 필수 | string |
| `dataType` | 필수 | { base, length, precision, scale } |
| `id` |  | string |
| `category` |  | string |
| `physicalTypes` |  | object |
| `validValues` |  | { value, meaning } 목록 |
| `default` |  | string / number / boolean / { expression } |
| `definition` |  | string |
| `ext` |  | object |
| `file` |  | string |

### `update_domain`

> Changes a domain of the standard dictionary; the type of every attribute on it follows. The dictionary may be shared by several models. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `id` | 필수 | string |
| `set` |  | { name, category, type, physicalTypes, validValues, default, definition, ext } |
| `unset` |  | "category" / "physicalTypes" / "validValues" / "default" / "definition" / "ext" 목록 |

### `delete_object`

> Deletes an entity, attribute, key, relationship, subject area, subtype cluster, or a word, term or domain of the dictionary. What depends on it goes too: deleting an entity deletes its relationships and the attributes that migrated from it. Deleting a subject area keeps its entities. Refused when it would leave the model invalid, such as a domain in use. Look at pending in the result for what else changes. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `kind` | 필수 | "entity" / "attribute" / "key" / "relationship" / "subjectArea" / "subtype" / "word" / "term" / "domain" |
| `id` | 필수 | string |
| `entity` |  | string |

### `apply_changeset`

> Writes a pending changeset to the model files: runs its commands on the files as they are now and, when they still apply, writes the files that change and removes the changeset file. Without changeset it applies the open changeset of the model. Call validate_model next.

필드 없음.

### `validate_model`

> Checks the models in the opened folder (or the one given, or one with a pending changeset on it) against the rules of the file format, and gives the errors and warnings with their rule ids, paged. Errors here are a result, not a failure. Writes nothing.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `limit` |  | integer |
| `cursor` |  | string |

### `check_naming`

> Checks the attributes of a model against the standard dictionary (words, terms, domains) and gives the rate of those that comply and the violations, paged. Needs a model without validation errors. Writes nothing. Call lookup_term for a name that does not comply.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `kinds` |  | "unknown-word" / "term" / "abbreviation" / "domain" / "unassessable" 목록 |
| `limit` |  | integer |
| `cursor` |  | string |

### `generate_ddl`

> Generates the DDL (CREATE TABLE, keys, foreign keys) of a model for MySQL or PostgreSQL, in pages of lines (startLine, maxLines). Needs a model without validation errors. Writes no file: the text is in the result. prerequisites names the schemas and types the database must have first. Join the pages in order for the whole text.

| 필드 | 필수 | 값 |
| --- | --- | --- |
| `dialect` | 필수 | "mysql" / "postgresql" |
| `startLine` |  | integer |
| `maxLines` |  | integer |
