import type { Model } from '../model/types.js';

/** The dialects `importDdl` reads (FR-01). */
export type DdlImportDialect = 'mysql' | 'postgresql';

/** The options of `importDdl` (FR-01). */
export interface DdlImportOptions {
  /** An id of the format. `imported` when not given. */
  modelId?: string;
  /** A non-empty text. `modelId` when not given. */
  modelName?: string;
  /** `false` turns off the draft of subject areas (FR-09). `true` when not given. */
  subjectAreas?: boolean;
}

/** The 22 codes of FR-10. */
export type DdlImportIssueCode =
  | 'input-too-large'
  | 'no-tables'
  | 'internal'
  | 'unparsed-statement'
  | 'unsupported-statement'
  | 'unsupported-alter'
  | 'constraint-ignored'
  | 'option-ignored'
  | 'index-skipped'
  | 'duplicate-table'
  | 'duplicate-column'
  | 'duplicate-primary-key'
  | 'unknown-table'
  | 'unknown-column'
  | 'foreign-key-unknown-table'
  | 'foreign-key-no-key'
  | 'foreign-key-invalid'
  | 'foreign-key-not-representable'
  | 'foreign-key-type'
  | 'foreign-key-mixed-nullability'
  | 'auto-increment-removed'
  | 'sequence-not-imported';

/** A problem of the import (FR-10). */
export interface DdlImportIssue {
  code: DdlImportIssueCode;
  severity: 'error' | 'warning';
  /** The place in the input text, both from 1 (FR-01). */
  line?: number;
  column?: number;
  /** Not made one line. */
  message: string;
}

/** The counts of FR-01. */
export interface DdlImportCounts {
  statements: {
    imported: number;
    ignored: number;
    unsupported: number;
    unparsed: number;
  };
  entities: number;
  attributes: number;
  primaryKeys: number;
  alternateKeys: number;
  inversionKeys: number;
  relationships: number;
  subjectAreas: number;
}

/** The result of `importDdl` (FR-01). */
export interface DdlImport {
  /** Only when there is no error. */
  model?: Model;
  /** Sorted (FR-01). */
  issues: DdlImportIssue[];
  counts: DdlImportCounts;
}
