import {
  removeChangeset,
  replayChangeset,
  saveModel,
} from '../changeset/index.js';
import { successResult, ToolFailure } from '../errors.js';
import {
  changesetNotFound,
  issueCounts,
  openChangeset,
  openModel,
  pickModel,
  readChangeset,
  staleFailure,
  type Pending,
} from '../model.js';
import { describeError } from '../text.js';
import { DESCRIPTIONS } from './descriptions.js';
import type { ToolDefinition } from './define.js';

/** What the `io` of a changeset file not removed starts with (appendix C.2). */
const NOT_REMOVED =
  'The model was written, but the changeset file could not be removed: ';

/**
 * `apply_changeset` (FR-07): runs a pending changeset on the files as they
 * are, writes the model, then removes the changeset file. The same with
 * auto-apply on or off.
 */
export const applyTool: Omit<ToolDefinition, 'annotations'> = {
  name: 'apply_changeset',
  description: DESCRIPTIONS.apply_changeset,
  async run(input, ctx) {
    const picked = await pickModel(ctx.fs, input.model as string | undefined);
    const opened = await openModel(ctx.fs, picked);
    let pending: Pending | undefined;
    if (typeof input.changeset === 'string') {
      pending = {
        id: input.changeset,
        changeset: await readChangeset(ctx.fs, opened, input.changeset),
      };
    } else {
      pending = await openChangeset(ctx.fs, ctx.openChangesets, opened);
      if (pending === undefined) {
        throw await changesetNotFound(ctx.fs, picked, 'No open changeset');
      }
    }
    const { id, changeset } = pending;
    const read = opened.loaded.model;
    const replay = replayChangeset(read, id, changeset, opened.reservedFiles);
    if (!replay.ok) throw staleFailure(id, replay);
    const saved = await saveModel(ctx.fs, read, replay.model);
    try {
      await removeChangeset(ctx.fs, picked.dir, id);
    } catch (error) {
      throw new ToolFailure({
        code: 'io',
        message: `${NOT_REMOVED}${describeError(error)}`,
      });
    }
    if (ctx.openChangesets.get(picked.dir) === id) {
      ctx.openChangesets.delete(picked.dir);
    }
    return successResult({
      model: { dir: picked.shown, id: opened.id, name: opened.name },
      applied: true,
      changeset: id,
      commands: changeset.commands.length,
      written: saved.written,
      removed: saved.removed,
      issues: issueCounts([...opened.loaded.issues, ...replay.issues]),
    });
  },
};
