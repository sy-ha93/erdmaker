import type {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/server';
import type { ChangesetAuthor, GuardedAdapter } from '../changeset/index.js';
import type { ToolName } from '../schemas/tools.js';

/** What a tool's handler works with: the server object's state and settings. */
export interface ToolContext {
  fs: GuardedAdapter;
  autoApply: boolean;
  now: () => Date;
  random: () => string;
  /** Model folder → the id of its open changeset (FR-01). */
  openChangesets: Map<string, string>;
  /** The `author` of a new changeset made by this call (FR-03). */
  author(): ChangesetAuthor;
}

/** A tool as the server registers it. */
export interface ToolDefinition {
  name: ToolName;
  description: string;
  annotations: ToolAnnotations;
  /**
   * Answers an input that passed the input checks. Throws `ToolFailure`
   * for a tool error; anything else it throws is `io` or `internal`.
   */
  run(
    input: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<CallToolResult>;
}

/** Appendix A.0: the read, check and generate tools. */
export const READ_ONLY: ToolAnnotations = Object.freeze({
  readOnlyHint: true,
  idempotentHint: true,
});

/** Appendix A.0: the edit tools; they write model files only with auto-apply on. */
export const editAnnotations = (autoApply: boolean): ToolAnnotations => ({
  readOnlyHint: false,
  destructiveHint: autoApply,
  idempotentHint: false,
});

/** Appendix A.0: `apply_changeset`. */
export const APPLY: ToolAnnotations = Object.freeze({
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
});
