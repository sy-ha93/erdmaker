export {
  checkNaming,
  decomposeTerm,
  namingFor,
  resolveType,
} from './command/dictionary/naming.js';
export type {
  Decomposition,
  Naming,
  NamingReport,
  NamingViolation,
  ResolvedType,
} from './command/dictionary/types.js';
export { createEditor } from './command/editor.js';
export { ddlDialects } from './ddl/dialects/index.js';
export { exportDdl } from './ddl/export.js';
export {
  ddlPrerequisites,
  type DdlPrerequisites,
} from './ddl/prerequisites.js';
export type {
  DdlColumn,
  DdlDialect,
  DdlExport,
  DdlForeignKey,
  DdlIssue,
  DdlIssueCode,
  DdlKey,
  DdlNameKind,
  DdlTable,
  DdlTypeMapping,
} from './ddl/types.js';
export { importDdl } from './ddl-import/import.js';
export type {
  DdlImport,
  DdlImportDialect,
  DdlImportIssue,
  DdlImportIssueCode,
  DdlImportOptions,
} from './ddl-import/types.js';
export { exportDbml } from './dbml/export.js';
export {
  importDbml,
  type DbmlImport,
  type DbmlImportIssue,
  type DbmlImportOptions,
} from './dbml/import.js';
export {
  type DocsExport,
  type DocsOptions,
  exportDocs,
} from './docs/export.js';
export {
  markedDefault,
  markedList,
  markedValidValues,
  markedWords,
} from './docs/facts.js';
export { docsTemplate } from './docs/template.js';
export {
  readWorkbook,
  type WorkbookRead,
  type WorkbookRow,
  type WorkbookSheet,
} from './docs/workbook.js';
export { exportMermaid, type MermaidOptions } from './mermaid/export.js';
export { listReservedFiles } from './command/paths.js';
export { commandSchemas } from './command/schemas.js';
export { rolenameNeeds } from './command/sync/needs.js';
export { slugify } from './command/slug.js';
export type {
  Command,
  CommandResult,
  Editor,
  RejectionCode,
  RolenameNeed,
} from './command/types.js';
export { writeChanges } from './command/write-changes.js';
export {
  type DiffChange,
  type DiffCount,
  type DiffField,
  type DiffItem,
  type DiffKind,
  diffModels,
  type DiffPart,
  type ModelDiff,
} from './diff/diff.js';
export {
  FileNotFoundError,
  type FileEntry,
  type FileSystemAdapter,
} from './fs/adapter.js';
export { createMemoryFileSystem } from './fs/memory.js';
export { type LoadResult, loadModel } from './model/load.js';
export { type SerializedFile, serializeModel } from './model/serialize.js';
export type {
  AttributeData,
  DataType,
  DefaultValue,
  DictionaryData,
  EntityData,
  Ext,
  Issue,
  JsonValue,
  KeyData,
  LayoutData,
  ManifestData,
  Model,
  ModelItem,
  NameSource,
  PhysicalTypes,
  Position,
  PositionIndex,
  ReadonlyModel,
  ReferentialAction,
  RelationshipData,
  Scope,
  Severity,
  Side,
  SubjectAreaData,
  SubtypeData,
  ValidValue,
} from './model/types.js';
export { type DdlProjectResult, exportDdlProject } from './project/ddl.js';
export {
  diffProjects,
  type DiffSide,
  type ProjectDiff,
  type ProjectDiffModel,
} from './project/diff.js';
export { findModels, type FoundModels } from './project/find.js';
export {
  checkNamingProject,
  type NamingProjectResult,
} from './project/naming.js';
export {
  type ModelCounts,
  type ModelResult,
  type ProjectResult,
  validateProject,
} from './project/validate.js';
export { validateModel } from './validate/index.js';
export { writeModel } from './model/write.js';
export { ddlTypes } from './ddl/type-texts.js';
export {
  type MergeCandidate,
  type MergeNote,
  type MergeItem,
  type MergeOptions,
  type MergePlan,
  type MergeRename,
  planDdlMerge,
  withNeeds,
} from './ddl-merge/plan.js';
export { ddlAlter } from './ddl-alter/alter.js';
export type {
  AlterWarning,
  AlterWarningCode,
  DdlAlter,
} from './ddl-alter/types.js';
export {
  ddlMergeCommand,
  type MergeCommandOptions,
} from './ddl-merge/command.js';
export {
  type MergeConflict,
  type MergeKind,
  mergeModels,
  type ModelMergeOptions,
  type MergeResult,
  type MergeSide,
} from './merge/merge.js';
export {
  type FolderConflict,
  type FolderMerge,
  type FolderMergePlan,
  type FolderMergeResult,
  type MergeLeft,
  type MergeRead,
  MergeRefused,
  type MergeRefusalCode,
  type MergeVersions,
  readMergeVersions,
} from './merge/folder.js';
