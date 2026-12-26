import type { DdlIssue } from '../ddl/types.js';

/** What a person must look at before running the draft. */
export type AlterWarningCode =
  /** Its `DROP` is written as a comment. */
  | 'drop-table'
  | 'drop-column'
  /** A removed column stays until its `DROP` runs, and new rows need a value for it. */
  | 'kept-not-null'
  /** Fails, or fills in values, when the table has rows. */
  | 'add-not-null'
  /** Fails when a row has NULL. */
  | 'set-not-null'
  /** Fails, or cuts, when a value is longer. */
  | 'length-reduced'
  /** Values are rounded or lose a part, and nothing fails. */
  | 'values-cut'
  /** Values are read or written in the session's time zone. */
  | 'time-zone'
  /** Values become longer: zeros are added on the right. */
  | 'zeros-added'
  /** Values are converted, or it fails. */
  | 'type-changed'
  /** Fails when rows have the same values. */
  | 'add-unique'
  /** Fails when a row has no parent. */
  | 'add-foreign-key'
  /** What makes the values is not written in full. */
  | 'auto-increment'
  /** Another table or column takes a removed one's name: that one is `to` until it is dropped. */
  | 'name-in-use'
  /** A schema or a type the database must have first. */
  | 'prerequisite';

export interface AlterWarning {
  code: AlterWarningCode;
  /** The table under its later name (`schema.name`); `''` for a prerequisite. */
  table: string;
  /** The column, key or prerequisite. */
  name?: string;
  from?: string;
  to?: string;
  message: string;
}

export interface DdlAlter {
  /** `''` when either side has an error. */
  text: string;
  /** Statements to run; the commented ones are not counted. */
  statements: number;
  /** Statements written as comments. */
  commented: number;
  warnings: AlterWarning[];
  /** The problems of exporting each side; errors leave `text` empty. */
  issues: { before: DdlIssue[]; after: DdlIssue[] };
}
