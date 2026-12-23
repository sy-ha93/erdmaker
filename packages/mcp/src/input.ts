import { BAD_CURSOR, isCursor } from './paging.js';
import { checkInput } from './schemas/check.js';
import type { ToolName } from './schemas/tools.js';

/** The `rename` and `delete_object` kinds that name their entity (FR-06). */
const IN_ENTITY = new Set(['attribute', 'key']);

/** The fields an update must have one of, or it would change nothing (appendix A.5). */
const CHANGES: Partial<Record<ToolName, readonly string[]>> = {
  update_entity: ['set', 'unset'],
  update_attribute: ['set', 'unset', 'primaryKey', 'before'],
  update_relationship: [
    'set',
    'unset',
    'rolenames',
    'clearRolenames',
    'resync',
  ],
  update_key: ['set', 'unset'],
  update_subject_area: ['set', 'unset', 'addEntities', 'removeEntities'],
  update_subtype: ['set', 'unset', 'addMembers', 'removeMembers'],
  update_word: ['set', 'unset'],
  update_term: ['set', 'unset'],
  update_domain: ['set', 'unset'],
};

/**
 * The first rule the schema cannot say that `input` breaks (FR-05 1,
 * FR-06 `rename`, appendix A.5, FR-10 `cursor`), in the order of appendix C.2. `input`
 * has passed the schema.
 */
function ruleProblem(
  tool: ToolName,
  input: Record<string, unknown>,
): string | undefined {
  if (input.changeset !== undefined && input.newChangeset === true) {
    return 'changeset and newChangeset cannot be given together';
  }
  const oneOf = CHANGES[tool];
  if (
    oneOf !== undefined &&
    oneOf.every((name) => !Object.hasOwn(input, name))
  ) {
    return `${tool} needs one of ${oneOf.join(', ')}`;
  }
  if (tool === 'rename' || tool === 'delete_object') {
    const kind = input.kind as string;
    if (
      tool === 'rename' &&
      input.name === undefined &&
      input.physicalName === undefined
    ) {
      return 'rename needs name or physicalName';
    }
    if (IN_ENTITY.has(kind) && input.entity === undefined) {
      return `${tool} of ${kind} needs entity`;
    }
    if (!IN_ENTITY.has(kind) && input.entity !== undefined) {
      return `${tool} of ${kind} does not take entity`;
    }
    if (kind === 'subjectArea' && input.physicalName !== undefined) {
      return 'rename of subjectArea does not take physicalName';
    }
  }
  if (typeof input.cursor === 'string' && !isCursor(input.cursor)) {
    return BAD_CURSOR;
  }
  return undefined;
}

/**
 * Why `input` is not an input of `tool` (FR-11 `invalid-input`): the
 * schema first, then the server's rules (appendix C.2). Reads no file.
 */
export function inputProblem(
  tool: ToolName,
  input: Record<string, unknown>,
): string | undefined {
  return checkInput(tool, input) ?? ruleProblem(tool, input);
}
