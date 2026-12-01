import {
  rolenameNeeds,
  type CommandResult,
  type Issue,
  type ReadonlyModel,
} from '@erdmaker/core';
import type { CallToolResult } from '@modelcontextprotocol/server';
import {
  changesetPath,
  chooseChangesetId,
  formatTimestamp,
  recordGenerated,
  recordGeneratedKeys,
  replayChangeset,
  runBatch,
  saveModel,
  writeChangeset,
  type Changeset,
} from '../changeset/index.js';
import { successResult, ToolFailure, type ToolErrorBody } from '../errors.js';
import {
  issueCounts,
  openChangeset,
  openModel,
  pickModel,
  readChangeset,
  staleFailure,
  type ModelHead,
  type Opened,
  type Pending,
} from '../model.js';
import { pendingChanges } from '../pending.js';
import type { ToolName } from '../schemas/tools.js';
import { DESCRIPTIONS } from './descriptions.js';
import type { ToolContext, ToolDefinition } from './define.js';

// FR-04 to FR-06: the four edit tools. They make core commands from their
// input, run them after the changeset they join, and write the changeset
// (auto-apply off) or the model (auto-apply on).

type Command = Record<string, unknown>;
type Json = Record<string, unknown>;
type EditTool = Extract<
  ToolName,
  'create_entity' | 'add_attribute' | 'create_relationship' | 'rename'
>;

/** The fields every edit tool takes for the changeset, never put in a command (FR-06). */
const ENVELOPE = ['model', 'changeset', 'newChangeset', 'title', 'description'];

/** `input` without the envelope fields and `also`, in the order given. */
function fieldsOf(input: Json, also: readonly string[] = []): Command {
  const fields: Command = {};
  for (const [key, value] of Object.entries(input)) {
    if (!ENVELOPE.includes(key) && !also.includes(key)) fields[key] = value;
  }
  return fields;
}

/** `command` with the id the run gave it written in at the end, when it named none (FR-04). */
function withId(command: Command, id: string | null | undefined): Command {
  return command.id === undefined && typeof id === 'string'
    ? { ...command, id }
    : command;
}

/** A run of the joined changeset's commands and new ones that the core took. */
interface Ran {
  model: ReadonlyModel;
  issues: readonly Readonly<Issue>[];
  /** The ids of the new commands only. */
  ids: (string | null)[];
}

/** The core refused a batch; `batch` is the batch it refused. */
class Refused extends Error {
  constructor(
    readonly result: Extract<CommandResult, { ok: false }>,
    readonly batch: readonly Command[],
  ) {
    super(result.message);
    this.name = 'Refused';
  }
}

/** Runs the joined commands then `commands` on a new editor; throws `Refused`. */
type Run = (commands: readonly Command[]) => Ran;

/** The final batch (FR-04): the commands with every id written in, and its run. */
interface Final {
  added: Command[];
  ran: Ran;
}

/**
 * Runs `commands`; when the run gave ids to commands that named none,
 * writes them in and runs the final batch again (FR-04 "최종 묶음이 정한다").
 */
function finish(commands: Command[], run: Run): Final {
  const ran = run(commands);
  const added = commands.map((command, i) => withId(command, ran.ids[i]));
  if (added.every((command, i) => command === commands[i])) {
    return { added, ran };
  }
  return { added, ran: run(added) };
}

/** The first primary key of an entity of the view (FR-06 `add_attribute`). */
function primaryKeyOf(
  view: ReadonlyModel,
  entity: unknown,
): { id: string; attributes: readonly string[] } | undefined {
  const found = view.entities.find((item) => item.data.id === entity);
  return found?.data.keys?.find((key) => key.kind === 'primary');
}

/** The `set` of a `rename` (appendix A.2). */
function renameSet(input: Json): Command {
  const set: Command = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.physicalName !== undefined) {
    set.physical = { name: input.physicalName };
  }
  return set;
}

/**
 * The new commands of a call, in the order of FR-06, with the ids of the
 * earlier ones asked of the core first where a later one names them, and
 * the run of the final batch.
 */
function newCommands(
  tool: EditTool,
  input: Json,
  view: ReadonlyModel,
  run: Run,
): Final {
  switch (tool) {
    case 'create_entity': {
      const entity: Command = {
        type: 'entity.create',
        ...fieldsOf(input, ['attributes']),
      };
      const items = input.attributes as Json[] | undefined;
      if (items === undefined) return finish([entity], run);
      const named = withId(entity, run([entity]).ids[0]);
      const attributes = items.map((item) => {
        const fields: Command = { ...item };
        delete fields.primaryKey;
        return { type: 'attribute.create', entity: named.id, ...fields };
      });
      const inKey = items.flatMap((item, i) =>
        item.primaryKey === true ? [i] : [],
      );
      if (inKey.length === 0) return finish([named, ...attributes], run);
      const ids = run([named, ...attributes]).ids;
      const pinned = attributes.map((item, i) => withId(item, ids[i + 1]));
      return finish(
        [
          named,
          ...pinned,
          {
            type: 'key.create',
            entity: named.id,
            kind: 'primary',
            attributes: inKey.map((i) => pinned[i]!.id),
          },
        ],
        run,
      );
    }
    case 'add_attribute': {
      const attribute: Command = {
        type: 'attribute.create',
        ...fieldsOf(input, ['primaryKey']),
      };
      if (input.primaryKey !== true) return finish([attribute], run);
      const named = withId(attribute, run([attribute]).ids[0]);
      const key = primaryKeyOf(view, input.entity);
      return finish(
        [
          named,
          key === undefined
            ? {
                type: 'key.create',
                entity: input.entity,
                kind: 'primary',
                attributes: [named.id],
              }
            : {
                type: 'key.update',
                entity: input.entity,
                id: key.id,
                set: { attributes: [...key.attributes, named.id] },
              },
        ],
        run,
      );
    }
    case 'create_relationship':
      return finish([{ type: 'relationship.create', ...fieldsOf(input) }], run);
    case 'rename': {
      const inEntity = input.kind === 'attribute' || input.kind === 'key';
      return finish(
        [
          {
            type: `${input.kind as string}.update`,
            ...(inEntity ? { entity: input.entity } : {}),
            id: input.id,
            set: renameSet(input),
          },
        ],
        run,
      );
    }
  }
}

/** What a call changed, read from the model after the final batch (appendix B.2). */
function resultOf(
  tool: EditTool,
  input: Json,
  model: ReadonlyModel,
  added: readonly Command[],
): Json {
  const entity = (id: unknown) =>
    model.entities.find((item) => item.data.id === id)?.data;
  const relationship = (id: unknown) =>
    model.relationships.find((item) => item.data.id === id)?.data;
  switch (tool) {
    case 'create_entity':
      return { entity: entity(added[0]!.id) };
    case 'add_attribute':
      return { entity: entity(input.entity) };
    case 'create_relationship': {
      const made = relationship(added[0]!.id);
      return made === undefined || made.kind === 'many-to-many'
        ? { relationship: made }
        : { relationship: made, child: entity(made.child) };
    }
    case 'rename':
      switch (input.kind) {
        case 'entity':
          return { entity: entity(input.id) };
        case 'relationship':
          return { relationship: relationship(input.id) };
        case 'subjectArea':
          return {
            subjectArea: model.subjectAreas.find(
              (item) => item.data.id === input.id,
            )?.data,
          };
        default:
          return { entity: entity(input.entity) };
      }
  }
}

/**
 * The tool error of a refused batch (FR-04 "잇기"): the core's refusal,
 * with the refused command when the core named its index, and for a
 * `create_relationship` refused by validation the rolenames it needs (FR-06).
 */
function refusal(
  tool: EditTool,
  input: Json,
  view: ReadonlyModel,
  refused: Refused,
): ToolFailure {
  const { code, message, issues, index } = refused.result;
  const body: ToolErrorBody = { code, message, issues, index };
  if (index !== undefined) body.command = refused.batch[index];
  if (
    tool === 'create_relationship' &&
    code === 'validation' &&
    input.kind !== 'many-to-many'
  ) {
    const query = {
      parent: input.parent,
      child: input.child,
      kind: input.kind,
      ...(input.parentKey === undefined ? {} : { parentKey: input.parentKey }),
      ...(input.id === undefined ? {} : { id: input.id }),
    } as Parameters<typeof rolenameNeeds>[1];
    const needed = rolenameNeeds(view, query).filter((need) => need.needed);
    if (needed.length > 0) body.rolenameNeeds = needed;
  }
  return new ToolFailure(body);
}

/** The new commands of a call after `joined`, or the tool error of their refusal. */
function make(
  tool: EditTool,
  input: Json,
  opened: Opened,
  view: ReadonlyModel,
  joined: readonly Command[],
): Final {
  const read = opened.loaded.model;
  const run: Run = (commands) => {
    const batch = [...joined, ...commands];
    const result = runBatch(read, batch, opened.reservedFiles);
    if (!result.ok) throw new Refused(result, batch);
    return {
      model: result.model,
      issues: result.issues,
      ids: (result.ids ?? []).slice(joined.length),
    };
  };
  try {
    return newCommands(tool, input, view, run);
  } catch (error) {
    if (error instanceof Refused) throw refusal(tool, input, view, error);
    throw error;
  }
}

/** The changeset a call joins (FR-05 3.1): the one given, none for a new one, else the open one. */
async function toJoin(
  input: Json,
  ctx: ToolContext,
  opened: Opened,
): Promise<Pending | undefined> {
  if (typeof input.changeset === 'string') {
    return {
      id: input.changeset,
      changeset: await readChangeset(ctx.fs, opened, input.changeset),
    };
  }
  if (input.newChangeset === true) return undefined;
  return openChangeset(ctx.fs, ctx.openChangesets, opened);
}

/** One call of an edit tool (FR-05). */
async function edit(
  tool: EditTool,
  input: Json,
  ctx: ToolContext,
): Promise<CallToolResult> {
  const picked = await pickModel(ctx.fs, input.model as string | undefined);
  const opened = await openModel(ctx.fs, picked);
  const head: ModelHead = {
    dir: picked.shown,
    id: opened.id,
    name: opened.name,
  };
  const read = opened.loaded.model;

  if (ctx.autoApply) {
    const { added, ran } = make(tool, input, opened, read, []);
    const saved = await saveModel(ctx.fs, read, ran.model);
    return successResult({
      model: head,
      applied: true,
      added,
      written: saved.written,
      removed: saved.removed,
      issues: issueCounts([...opened.loaded.issues, ...ran.issues]),
      result: resultOf(tool, input, ran.model, added),
    });
  }

  const joined = await toJoin(input, ctx, opened);
  let view: ReadonlyModel = read;
  if (joined !== undefined) {
    const replay = replayChangeset(
      read,
      joined.id,
      joined.changeset,
      opened.reservedFiles,
    );
    if (!replay.ok) throw staleFailure(joined.id, replay);
    view = replay.model;
  }
  const before = joined?.changeset.commands ?? [];
  const { added, ran } = make(tool, input, opened, view, before);
  const commands = [...before, ...added];
  const date = ctx.now();
  const stamp = formatTimestamp(date);
  const id =
    joined?.id ??
    (await chooseChangesetId(ctx.fs, picked.dir, date, ctx.random));
  const changeset: Changeset =
    joined === undefined
      ? {
          version: 1,
          model: opened.id,
          createdAt: stamp,
          author: ctx.author(),
          commands,
        }
      : { ...joined.changeset, updatedAt: stamp, commands };
  if (typeof input.title === 'string') changeset.title = input.title;
  if (typeof input.description === 'string') {
    changeset.description = input.description;
  }
  changeset.generated = recordGenerated(read, ran.model);
  changeset.generatedKeys = recordGeneratedKeys(read, ran.model, commands);
  await writeChangeset(ctx.fs, picked.dir, id, changeset);
  ctx.openChangesets.set(picked.dir, id);
  return successResult({
    model: head,
    applied: false,
    changeset: {
      id,
      file: changesetPath(picked.dir, id),
      commands: commands.length,
      created: joined === undefined,
    },
    added,
    pending: pendingChanges(read, ran.model),
    result: resultOf(tool, input, ran.model, added),
  });
}

const editTool = (name: EditTool): Omit<ToolDefinition, 'annotations'> => ({
  name,
  description: DESCRIPTIONS[name],
  run: (input, ctx) => edit(name, input, ctx),
});

/** The four edit tools, in the order of appendix A; the server adds their annotations. */
export const editTools: readonly Omit<ToolDefinition, 'annotations'>[] = [
  editTool('create_entity'),
  editTool('add_attribute'),
  editTool('create_relationship'),
  editTool('rename'),
];
