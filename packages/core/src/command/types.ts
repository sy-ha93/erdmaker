import type {
  DataType,
  DefaultValue,
  Ext,
  Issue,
  KeyData,
  NameSource,
  PhysicalTypes,
  ReadonlyModel,
  RelationshipData,
  Scope,
  SubtypeData,
  ValidValue,
} from '../model/types.js';

/** Fields every entity command may set (spec appendix A). */
interface EntityFields {
  name: string;
  definition?: string;
  note?: string;
  scope?: Scope;
  nameSource?: NameSource;
  physical?: { name?: string; schema?: string };
  ext?: Ext;
}

export interface EntityCreateCommand extends EntityFields {
  type: 'entity.create';
  id?: string;
  /** A subject area the new entity joins. */
  subjectArea?: string;
}

export interface EntityUpdateCommand {
  type: 'entity.update';
  id: string;
  set?: Partial<EntityFields>;
  unset?: readonly (
    | 'definition'
    | 'note'
    | 'scope'
    | 'nameSource'
    | 'physical'
    | 'physical.name'
    | 'physical.schema'
    | 'ext'
  )[];
}

export interface EntityDeleteCommand {
  type: 'entity.delete';
  id: string;
}

/**
 * Fields every attribute command may set, `type` named as the attribute's
 * data field. `domain` and `type` are set in `DomainOrType`, as one or the
 * other (spec FR-07).
 */
interface AttributeFields {
  name: string;
  definition?: string;
  note?: string;
  scope?: Scope;
  term?: string;
  nullable?: boolean;
  default?: DefaultValue;
  validValues?: readonly ValidValue[];
  physical?: { name?: string; types?: PhysicalTypes };
  nameSource?: NameSource;
  ext?: Ext;
}

/** A domain or a data type, never both: the command schema refuses the pair. */
type DomainOrType<TypeField extends string> =
  | ({ domain?: string } & { [F in TypeField]?: never })
  | ({ domain?: never } & { [F in TypeField]?: DataType });

interface AttributeCreateFields extends AttributeFields {
  type: 'attribute.create';
  entity: string;
  id?: string;
  /** The attribute it goes before; absent: the end. */
  before?: string;
}

/**
 * `attribute.create`. `dataType` is stored as the attribute's `type` (the
 * command's `type` names the command).
 */
export type AttributeCreateCommand = AttributeCreateFields &
  DomainOrType<'dataType'>;

export interface AttributeUpdateCommand {
  type: 'attribute.update';
  entity: string;
  id: string;
  set?: Partial<AttributeFields> & DomainOrType<'type'>;
  unset?: readonly (
    | 'definition'
    | 'note'
    | 'scope'
    | 'term'
    | 'domain'
    | 'type'
    | 'nullable'
    | 'default'
    | 'validValues'
    | 'physical'
    | 'physical.name'
    | 'physical.types'
    | 'nameSource'
    | 'ext'
  )[];
}

export interface AttributeDeleteCommand {
  type: 'attribute.delete';
  entity: string;
  id: string;
}

export interface AttributeMoveCommand {
  type: 'attribute.move';
  entity: string;
  id: string;
  before?: string;
}

interface KeyFields {
  kind: KeyData['kind'];
  name?: string;
  attributes: readonly string[];
  scope?: Scope;
  physical?: { name?: string };
  ext?: Ext;
}

export interface KeyCreateCommand extends KeyFields {
  type: 'key.create';
  entity: string;
  id?: string;
  before?: string;
}

export interface KeyUpdateCommand {
  type: 'key.update';
  entity: string;
  id: string;
  set?: Partial<KeyFields>;
  unset?: readonly ('name' | 'scope' | 'physical' | 'physical.name' | 'ext')[];
}

export interface KeyDeleteCommand {
  type: 'key.delete';
  entity: string;
  id: string;
}

export interface KeyMoveCommand {
  type: 'key.move';
  entity: string;
  id: string;
  before?: string;
}

interface SubjectAreaFields {
  name: string;
  definition?: string;
  group?: string;
  order?: number;
  ext?: Ext;
}

export interface SubjectAreaCreateCommand extends SubjectAreaFields {
  type: 'subjectArea.create';
  id?: string;
  /** Absent: none. */
  entities?: readonly string[];
}

export interface SubjectAreaUpdateCommand {
  type: 'subjectArea.update';
  id: string;
  set?: Partial<SubjectAreaFields>;
  unset?: readonly ('definition' | 'group' | 'order' | 'ext')[];
}

export interface SubjectAreaDeleteCommand {
  type: 'subjectArea.delete';
  id: string;
}

export interface SubjectAreaAddEntitiesCommand {
  type: 'subjectArea.addEntities';
  id: string;
  entities: readonly string[];
}

export interface SubjectAreaRemoveEntitiesCommand {
  type: 'subjectArea.removeEntities';
  id: string;
  entities: readonly string[];
}

/** Fields every relationship command may set (F04 appendix A). */
type RelationshipFields = Pick<
  RelationshipData,
  | 'name'
  | 'definition'
  | 'verbPhrase'
  | 'cardinality'
  | 'parentKey'
  | 'referentialIntegrity'
  | 'resolvedBy'
  | 'scope'
  | 'physical'
  | 'ext'
>;

/** A rolename for one pair, by the parent attribute's id (F04 FR-05). */
export interface RolenameInput {
  name: string;
  physical?: { name?: string };
}

export interface RelationshipCreateCommand extends RelationshipFields {
  type: 'relationship.create';
  kind: RelationshipData['kind'];
  parent: string;
  child: string;
  id?: string;
  /** By parent attribute id; `id` is the new target's (F04 FR-05). */
  rolenames?: Readonly<Record<string, RolenameInput & { id?: string }>>;
  /**
   * Attributes of the child that are there already and become the targets,
   * by parent attribute id. One keeps its id, place and names, and takes the
   * parent's type.
   */
  adopt?: Readonly<Record<string, string>>;
}

export interface RelationshipUpdateCommand {
  type: 'relationship.update';
  id: string;
  set?: Partial<RelationshipFields & { kind: RelationshipData['kind'] }>;
  unset?: readonly (
    | 'name'
    | 'definition'
    | 'verbPhrase'
    | 'cardinality'
    | 'parentKey'
    | 'referentialIntegrity'
    | 'resolvedBy'
    | 'scope'
    | 'physical'
    | 'physical.name'
    | 'ext'
  )[];
  /** Parent attribute ids whose targets lose their rolename. */
  clearRolenames?: readonly string[];
  rolenames?: Readonly<Record<string, RolenameInput>>;
  /** Marks the child to be reconciled (F04 FR-07). */
  resync?: true;
}

export interface RelationshipDeleteCommand {
  type: 'relationship.delete';
  id: string;
  /** The attributes it migrated stay, and stay in the child's keys. */
  keepAttributes?: true;
}

/** Fields every subtype command may set (F04 appendix A). */
type SubtypeFields = Pick<
  SubtypeData,
  | 'discriminator'
  | 'completeness'
  | 'exclusivity'
  | 'definition'
  | 'scope'
  | 'ext'
>;

type DiscriminatorValue = SubtypeData['members'][number]['discriminatorValue'];

/** A member of a new subtype: its `id` is made when not given (F04 FR-01). */
export interface SubtypeMemberInput {
  entity: string;
  id?: string;
  discriminatorValue?: DiscriminatorValue;
}

export interface SubtypeCreateCommand extends SubtypeFields {
  type: 'subtype.create';
  supertype: string;
  /** One or more. */
  members: readonly SubtypeMemberInput[];
  id?: string;
}

export interface SubtypeUpdateCommand {
  type: 'subtype.update';
  id: string;
  set?: Partial<SubtypeFields>;
  unset?: readonly (keyof SubtypeFields)[];
}

export interface SubtypeDeleteCommand {
  type: 'subtype.delete';
  id: string;
}

export interface SubtypeAddMemberCommand {
  type: 'subtype.addMember';
  subtype: string;
  entity: string;
  id?: string;
  discriminatorValue?: DiscriminatorValue;
  /** The member it goes before; absent: the end. */
  before?: string;
}

export interface SubtypeUpdateMemberCommand {
  type: 'subtype.updateMember';
  subtype: string;
  id: string;
  set?: { discriminatorValue?: DiscriminatorValue };
  unset?: readonly 'discriminatorValue'[];
  /** Marks the member's entity to be reconciled (F04 FR-07). */
  resync?: true;
}

export interface SubtypeRemoveMemberCommand {
  type: 'subtype.removeMember';
  subtype: string;
  id: string;
}

/** Fields every word command may set (F05 appendix A). */
interface WordFields {
  name: string;
  englishName?: string;
  abbreviation?: string;
  definition?: string;
  classifier?: boolean;
  synonyms?: readonly string[];
  forbiddenWords?: readonly string[];
  ext?: Ext;
}

export interface WordCreateCommand extends WordFields {
  type: 'word.create';
  id?: string;
  /** The dictionary file the word goes to: one the model has (F05 FR-01). */
  file?: string;
}

export interface WordUpdateCommand {
  type: 'word.update';
  id: string;
  set?: Partial<WordFields>;
  unset?: readonly Exclude<keyof WordFields, 'name'>[];
}

export interface WordDeleteCommand {
  type: 'word.delete';
  id: string;
}

/** Fields every term command may set (F05 appendix A). */
interface TermFields {
  name: string;
  /** Word ids in order, one or more; one may come twice. */
  words?: readonly string[];
  physicalName?: string;
  domain?: string;
  definition?: string;
  synonyms?: readonly string[];
  ext?: Ext;
}

export interface TermCreateCommand extends TermFields {
  type: 'term.create';
  id?: string;
  file?: string;
}

export interface TermUpdateCommand {
  type: 'term.update';
  id: string;
  set?: Partial<TermFields>;
  unset?: readonly Exclude<keyof TermFields, 'name'>[];
}

export interface TermDeleteCommand {
  type: 'term.delete';
  id: string;
}

/** Fields every domain command may set (F05 appendix A), but its type. */
interface DomainFields {
  name: string;
  category?: string;
  physicalTypes?: PhysicalTypes;
  validValues?: readonly ValidValue[];
  default?: DefaultValue;
  definition?: string;
  ext?: Ext;
}

/** `domain.create`. `dataType` is stored as the domain's `type`. */
export interface DomainCreateCommand extends DomainFields {
  type: 'domain.create';
  dataType: DataType;
  id?: string;
  file?: string;
}

export interface DomainUpdateCommand {
  type: 'domain.update';
  id: string;
  set?: Partial<DomainFields & { type: DataType }>;
  unset?: readonly Exclude<keyof DomainFields, 'name'>[];
}

export interface DomainDeleteCommand {
  type: 'domain.delete';
  id: string;
}

/** The coordinates of one node a `layout.placeNodes` puts (F10 appendix A.1). */
export interface LayoutNodePlace {
  x: number;
  y: number;
}

/** The display fields of a layout (F10 appendix A.2). */
interface LayoutDisplayFields {
  level?: 'entity' | 'key' | 'attribute';
  names?: 'logical' | 'physical' | 'both';
}

/**
 * `layout.placeNodes` (F10 FR-01): the layout of `subjectArea`, or of the
 * whole model without it; made when there is none.
 */
export interface LayoutPlaceNodesCommand {
  type: 'layout.placeNodes';
  subjectArea?: string;
  /** Entity id → its place; one node or more. */
  nodes: Readonly<Record<string, LayoutNodePlace>>;
  /**
   * `true` drops the layout's `edges` (F12): sides and waypoints set for the
   * old places do not fit boxes that were all arranged anew.
   */
  resetEdges?: true;
}

/** `layout.update` (F10 FR-01): the display of a layout, found as `layout.placeNodes` finds it. */
export interface LayoutUpdateCommand {
  type: 'layout.update';
  subjectArea?: string;
  set?: { display?: LayoutDisplayFields };
  unset?: readonly ('display' | 'display.level' | 'display.names')[];
}

/** Every command but `batch`: what a batch holds. */
export type SubCommand =
  | EntityCreateCommand
  | EntityUpdateCommand
  | EntityDeleteCommand
  | AttributeCreateCommand
  | AttributeUpdateCommand
  | AttributeDeleteCommand
  | AttributeMoveCommand
  | KeyCreateCommand
  | KeyUpdateCommand
  | KeyDeleteCommand
  | KeyMoveCommand
  | SubjectAreaCreateCommand
  | SubjectAreaUpdateCommand
  | SubjectAreaDeleteCommand
  | SubjectAreaAddEntitiesCommand
  | SubjectAreaRemoveEntitiesCommand
  | RelationshipCreateCommand
  | RelationshipUpdateCommand
  | RelationshipDeleteCommand
  | SubtypeCreateCommand
  | SubtypeUpdateCommand
  | SubtypeDeleteCommand
  | SubtypeAddMemberCommand
  | SubtypeUpdateMemberCommand
  | SubtypeRemoveMemberCommand
  | WordCreateCommand
  | WordUpdateCommand
  | WordDeleteCommand
  | TermCreateCommand
  | TermUpdateCommand
  | TermDeleteCommand
  | DomainCreateCommand
  | DomainUpdateCommand
  | DomainDeleteCommand
  | LayoutPlaceNodesCommand
  | LayoutUpdateCommand;

/** Sub-commands applied in turn, all or none (spec FR-08). */
export interface BatchCommand {
  type: 'batch';
  commands: readonly SubCommand[];
}

/** One change to a model, as plain JSON data (spec appendix A). */
export type Command = SubCommand | BatchCommand;

export type CommandType = Command['type'];

/** Why a call was refused (spec appendix B). */
export type RejectionCode =
  | 'invalid-command'
  | 'not-found'
  | 'ambiguous-target'
  | 'id-taken'
  | 'validation'
  | 'nothing-to-undo'
  | 'nothing-to-redo'
  | 'internal';

export type Issues = readonly Readonly<Issue>[];

export type CommandResult =
  | {
      ok: true;
      model: ReadonlyModel;
      issues: Issues;
      /** The id a create command gave its object. */
      id?: string;
      /** A batch's: per sub-command, the id a create gave, otherwise `null`. */
      ids?: (string | null)[];
    }
  | {
      ok: false;
      code: RejectionCode;
      message: string;
      issues: Issues;
      /** A batch's: the sub-command that was refused. */
      index?: number;
    };

/** Runs commands on one model, with undo and redo (spec FR-01). */
export interface Editor {
  /** The model now. */
  readonly model: ReadonlyModel;
  /** `validateModel` of the model now. */
  readonly issues: Issues;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  execute(command: unknown): CommandResult;
  undo(): CommandResult;
  redo(): CommandResult;
}

/**
 * One attribute of the key a relationship would migrate, as
 * `rolenameNeeds` answers it (F04 FR-05): whether `relationship.create`
 * would make its target only with a rolename, why, and a name to suggest
 * when another attribute of the child has the name.
 */
export interface RolenameNeed {
  /** The parent attribute's id. */
  readonly attribute: string;
  readonly needed: boolean;
  /** Only when needed. */
  readonly reason?: 'self-reference' | 'name-clash';
  /** Only for `name-clash`. */
  readonly suggestion?: RolenameSuggestion;
}

/** The names `rolenameNeeds` suggests for a rolename (F04 FR-05). */
export interface RolenameSuggestion {
  readonly name: string;
  readonly physical?: { readonly name: string };
}

/** What `rolenameNeeds` is asked about: the relationship it would make. */
export interface RolenameQuery {
  readonly parent: string;
  readonly child: string;
  readonly kind: 'identifying' | 'non-identifying' | 'many-to-many';
  readonly parentKey?: string;
  /** The id `relationship.create` will give it; made from the model when not given. */
  readonly id?: string;
}
