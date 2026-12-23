const READ =
  'erdmaker serves the data models (logical and physical) stored as files in one folder. ' +
  'Read with list_entities, get_entity, search_model, get_subject_area and lookup_term. ' +
  'Edit with the create_, add_ and update_ tools, rename and delete_object:';

const CHANGESETS =
  ' these do not change the model files. They append core commands to a pending changeset under ' +
  '<model>/.erdmaker/changesets/ and return its id. Later edits in this session go to the same ' +
  'changeset and see the earlier ones. Call apply_changeset to write the changeset to the model ' +
  'files, then validate_model.';

const AUTO_APPLY =
  ' these write the model files at once (auto-apply is on). Call validate_model after editing.';

const REST =
  ' Pass "changeset" to a read tool to see the model with a pending ' +
  'changeset applied. Ids never change: rename changes names only. When the folder holds several ' +
  'models, pass "model" (a folder path the error lists). Errors carry a code and, for rule ' +
  'violations, the rule id (R01–R12, P01, P02) of docs/format-v0.md.';

/** The server's `instructions` (appendix E.3), one paragraph. */
export function instructionsFor(autoApply: boolean): string {
  return `${READ}${autoApply ? AUTO_APPLY : CHANGESETS}${REST}`;
}
