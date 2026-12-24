import type { FileSystemAdapter, ReadonlyModel } from '@erdmaker/core';
import { createCalls } from './calls.js';
import { removeChangeset, replayChangeset } from './changeset/index.js';
import { ToolFailure } from './errors.js';
import {
  openChangeset,
  openModel,
  pickModel,
  staleFailure,
  type Pending,
} from './model.js';
import { pendingChanges, type PendingChange } from './pending.js';
import { toolInputSchemas, type ToolName } from './schemas/tools.js';
import { describeError } from './text.js';

export type { PendingChange } from './pending.js';
export type { ToolName } from './schemas/tools.js';

// The tools without the MCP protocol and without Node, for the web app's
// chat: the same handlers over an adapter that holds a copy of the model.

/** Tools the chat's model does not get: the person applies the proposal. */
const LEFT_OUT: ReadonlySet<ToolName> = new Set(['apply_changeset']);

/** The envelope fields (appendix A.0): there is one model and one proposal. */
const READ_ENVELOPE = ['model', 'changeset'];
const EDIT_ENVELOPE = [
  ...READ_ENVELOPE,
  'newChangeset',
  'title',
  'description',
];

/** The envelope fields among `properties`, a tool's input fields. */
const envelopeOf = (properties: Record<string, unknown>): readonly string[] =>
  'newChangeset' in properties ? EDIT_ENVELOPE : READ_ENVELOPE;

/** What an edit tool's description says of applying; here a person does. */
const APPLYING = / With auto-apply off it does not change the model files:.*$/s;
const PROPOSES = ' It is added to the proposal.';

/** A tool as a language model is told of it. */
export interface ToolboxTool {
  name: ToolName;
  description: string;
  /** JSON Schema of the input, an object. */
  inputSchema: Record<string, unknown>;
}

/** What a call gives the language model. */
export interface ToolboxResult {
  ok: boolean;
  text: string;
}

/** The edits proposed so far, checked against the model as it is now. */
export type Proposal =
  | { ok: true; commands: readonly unknown[]; changes: PendingChange[] }
  /** They no longer run on the model. */
  | { ok: false; message: string };

export interface ToolboxOptions {
  /** Holds one model; the toolbox keeps its changeset file there too. */
  fs: FileSystemAdapter;
  now(): Date;
  /** Six hex digits. */
  random(): string;
}

export interface Toolbox {
  readonly tools: readonly ToolboxTool[];
  /** Runs a tool on the model with the proposal on it. Never rejects. */
  call(name: string, input: unknown): Promise<ToolboxResult>;
  /** The proposal, or `null` when nothing is proposed. */
  proposal(): Promise<Proposal | null>;
  /** Forgets the proposal. */
  discard(): Promise<void>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function toolOf(name: ToolName, description: string): ToolboxTool {
  const schema = toolInputSchemas()[name] as Record<string, unknown>;
  const all = schema.properties as Record<string, unknown>;
  const properties = Object.fromEntries(
    Object.entries(all).filter(([key]) => !envelopeOf(all).includes(key)),
  );
  return {
    name,
    description: description.replace(APPLYING, PROPOSES),
    inputSchema: { ...schema, properties },
  };
}

export function createToolbox(options: ToolboxOptions): Toolbox {
  const calls = createCalls({ ...options, autoApply: false });
  const definitions = calls.tools.filter((tool) => !LEFT_OUT.has(tool.name));
  const { fs, openChangesets } = calls.context;

  /** The open changeset run on the model, or `undefined` when there is none. */
  async function replayed(): Promise<
    | { pending: Pending; before: ReadonlyModel; after: ReadonlyModel }
    | undefined
  > {
    const opened = await openModel(fs, await pickModel(fs, undefined));
    const pending = await openChangeset(fs, openChangesets, opened);
    if (pending === undefined) return undefined;
    const before = opened.loaded.model;
    const replay = replayChangeset(
      before,
      pending.id,
      pending.changeset,
      opened.reservedFiles,
    );
    if (!replay.ok) throw staleFailure(pending.id, replay);
    return { pending, before, after: replay.model };
  }

  return {
    tools: definitions.map((tool) => toolOf(tool.name, tool.description)),

    async call(name, input) {
      const tool = definitions.find((item) => item.name === name);
      if (tool === undefined) {
        return { ok: false, text: `invalid-input: no tool "${name}"` };
      }
      if (!isObject(input)) {
        return { ok: false, text: 'invalid-input: the input is not an object' };
      }
      const schema = toolInputSchemas()[tool.name] as {
        properties: Record<string, unknown>;
      };
      const given = () => {
        // The one open changeset: the read tools are to see the proposal,
        // what a call before this one still in the queue adds to it included.
        const [open] = openChangesets.values();
        const own = { ...input };
        for (const key of envelopeOf(schema.properties)) delete own[key];
        if (open !== undefined && 'changeset' in schema.properties) {
          own.changeset = open;
        }
        return own;
      };
      const result = await calls.call(tool, given, () => ({
        tool: 'erdmaker-web',
      }));
      return {
        ok: result.isError !== true,
        text: result.content
          .map((part) => (part.type === 'text' ? part.text : ''))
          .join('\n'),
      };
    },

    proposal: () =>
      calls.alone(async () => {
        try {
          const run = await replayed();
          if (run === undefined) return null;
          return {
            ok: true,
            commands: run.pending.changeset.commands,
            changes: pendingChanges(run.before, run.after),
          };
        } catch (error) {
          return {
            ok: false,
            message:
              error instanceof ToolFailure
                ? error.body.message
                : describeError(error),
          };
        }
      }),

    discard: () =>
      calls.alone(async () => {
        for (const [dir, id] of openChangesets) {
          await removeChangeset(fs, dir, id);
        }
        openChangesets.clear();
      }),
  };
}
