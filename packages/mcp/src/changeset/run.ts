import {
  createEditor,
  type CommandResult,
  type Issue,
  type ReadonlyModel,
} from '@erdmaker/core';
import { checkRecord, type RecordCheck } from './record.js';
import type { Changeset } from './types.js';

/** `commands` as one `batch` on a new editor of `model` (FR-04). */
export function runBatch(
  model: ReadonlyModel,
  commands: readonly unknown[],
  reservedFiles: readonly string[],
): CommandResult {
  return createEditor(model, { reservedFiles }).execute({
    type: 'batch',
    commands,
  });
}

export type Replay =
  | {
      ok: true;
      model: ReadonlyModel;
      issues: readonly Readonly<Issue>[];
      ids: (string | null)[];
    }
  | { ok: false; rejected: Extract<CommandResult, { ok: false }> }
  | { ok: false; stale: Extract<RecordCheck, { ok: false }> };

/**
 * Runs a changeset's commands on `model`, the model just read, and checks
 * its record against the run (FR-04). The record is checked only when the
 * run passed.
 */
export function replayChangeset(
  model: ReadonlyModel,
  id: string,
  changeset: Changeset,
  reservedFiles: readonly string[],
): Replay {
  const result = runBatch(model, changeset.commands, reservedFiles);
  if (!result.ok) return { ok: false, rejected: result };
  const check = checkRecord(id, changeset, model, result.model);
  if (!check.ok) return { ok: false, stale: check };
  return {
    ok: true,
    model: result.model,
    issues: result.issues,
    ids: result.ids ?? [],
  };
}
