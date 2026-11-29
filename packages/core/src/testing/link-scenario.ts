import { expect } from 'vitest';
import { createEditor } from '../command/editor.js';
import { InitialPaths } from '../command/paths.js';
import { reconcile } from '../command/sync/reconcile.js';
import { Roots } from '../command/sync/roots.js';
import { phaseStart } from '../command/sync/start.js';
import type { CommandResult, Editor } from '../command/types.js';
import { Working } from '../command/working.js';
import type {
  EntityData,
  Issue,
  Model,
  ReadonlyModel,
  RelationshipData,
} from '../model/types.js';
import { validateModel } from '../validate/index.js';
import { deepFreeze, snapshotOf } from './editing.js';

/**
 * Running relationship commands as the F04 scenarios do (plan 5.3): the
 * start model deep-frozen, every accepted command followed by the fixpoint
 * check (FR-04: reconciling an entity once more changes nothing) and, for a
 * clean start, no R04–R08 issue but the R04 `found 0` the case leaves on
 * purpose; undo gives the start model back and redo the result, both the
 * same objects. A refusal leaves the model as it was.
 */

const PLACES = {
  initial: new InitialPaths([]),
  reservedKeys: new Set<string>(),
  dictionaryFolders: [],
};

/** The ids of the entities of `model` that change when reconciled once more, as they are now. */
export function unfixed(model: ReadonlyModel): string[] {
  const working = new Working(model, PLACES);
  working.beginSubCommand();
  const start = phaseStart(working);
  const roots = new Roots(working);
  const out: string[] = [];
  for (let p = 0; p < model.entities.length; p += 1) {
    const result = reconcile({ world: working, start, roots, entity: p });
    if (!result.ok || result.change)
      out.push(String(model.entities[p]!.data.id));
  }
  return out;
}

const LINK_RULES = new Set(['R04', 'R05', 'R06', 'R07', 'R08']);

/** The R04–R08 issues of `model`. */
export const linkIssues = (model: ReadonlyModel): Issue[] =>
  validateModel(model).filter((issue) => LINK_RULES.has(issue.rule));

export interface ScenarioOptions {
  readonly reservedFiles?: readonly string[];
  /** The R04 `found 0` messages the case leaves on purpose. */
  readonly unmade?: readonly string[];
  /** Skip the fixpoint check of these entities (a dirty start the command does not reach). */
  readonly unreached?: readonly string[];
}

export interface Scenario {
  readonly editor: Editor;
  readonly start: ReadonlyModel;
  readonly result: CommandResult;
}

/** Runs `command` on an editor of `model` and checks what every F04 scenario checks. */
export function scenario(
  model: Model,
  command: unknown,
  options: ScenarioOptions = {},
): Scenario {
  deepFreeze(model);
  const before = snapshotOf(model);
  const editor = createEditor(
    model,
    options.reservedFiles ? { reservedFiles: options.reservedFiles } : {},
  );
  return check(editor, command, options, () =>
    expect(snapshotOf(model)).toEqual(before),
  );
}

/** Runs `command` on `editor` and checks it as `scenario` does. */
export function step(
  editor: Editor,
  command: unknown,
  options: ScenarioOptions = {},
): Scenario {
  return check(editor, command, options, () => {});
}

function check(
  editor: Editor,
  command: unknown,
  options: ScenarioOptions,
  same: () => void,
): Scenario {
  const start = editor.model;
  const clean = editor.issues.length === 0;
  const canUndo = editor.canUndo;
  const result = editor.execute(command);
  same();
  if (!result.ok) {
    expect(editor.model).toBe(start);
    expect(editor.canUndo).toBe(canUndo);
    return { editor, start, result };
  }
  const end = editor.model;
  const skip = new Set(options.unreached ?? []);
  expect(unfixed(end).filter((id) => !skip.has(id))).toEqual([]);
  if (clean) {
    const left = linkIssues(end).filter(
      (issue) =>
        !(
          issue.rule === 'R04' && (options.unmade ?? []).includes(issue.message)
        ),
    );
    expect(left).toEqual([]);
  }
  if (end !== start) {
    expect(editor.undo().ok).toBe(true);
    expect(editor.model).toBe(start);
    expect(editor.redo().ok).toBe(true);
    expect(editor.model).toBe(end);
  }
  return { editor, start, result };
}

/** The data of the entity `id` of `model`. */
export function entityOf(model: ReadonlyModel, id: string): EntityData {
  const item = model.entities.find((one) => one.data.id === id);
  if (!item) throw new Error(`no entity ${id}`);
  return item.data as EntityData;
}

/** The data of the relationship `id` of `model`, or `undefined`. */
export function relationshipOf(
  model: ReadonlyModel,
  id: string,
): RelationshipData | undefined {
  return model.relationships.find((one) => one.data.id === id)?.data as
    RelationshipData | undefined;
}

/** The message of a refusal with the F04 prefix. */
export const broken = (text: string) =>
  `The command would break the model: ${text}`;
