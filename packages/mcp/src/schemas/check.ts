import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import { compareCodeUnits } from '../changeset/util.js';
import { TOOL_NAMES, toolInputSchemas, type ToolName } from './tools.js';

let validators: ReadonlyMap<ToolName, ValidateFunction> | undefined;

/**
 * The compiled checks, one a tool, made on first use by one Ajv instance.
 * `strict: false`: in strict mode Ajv writes notices about the core's
 * schemas to the console (FR-11).
 */
function compiled(): ReadonlyMap<ToolName, ValidateFunction> {
  if (!validators) {
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const schemas = toolInputSchemas();
    validators = new Map(
      TOOL_NAMES.map((tool) => [tool, ajv.compile(schemas[tool])]),
    );
  }
  return validators;
}

/**
 * Why `input` does not fit the input schema of `tool`, or `undefined` when
 * it does (FR-11 `invalid-input`): `<instancePath or "/"> <Ajv message>`,
 * the first in code unit order of all the errors. The server's own rules
 * (FR-05 1, `rename`, `cursor`) are not checked here.
 */
export function checkInput(tool: ToolName, input: unknown): string | undefined {
  const validate = compiled().get(tool)!;
  if (validate(input)) return undefined;
  const messages = (validate.errors ?? []).map(
    (error) =>
      `${error.instancePath || '/'} ${error.message ?? ''}${
        error.keyword === 'additionalProperties'
          ? `: "${String(error.params.additionalProperty)}"`
          : ''
      }`,
  );
  return messages.sort(compareCodeUnits)[0];
}
