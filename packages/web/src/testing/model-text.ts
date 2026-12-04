/** Model files as text for tests; no file system here, so happy-dom can load it too. */

/** `files` with every path put under `dir/`. */
export function under(
  dir: string,
  files: Readonly<Record<string, string>>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => [`${dir}/${path}`, text]),
  );
}

/** A copy of `files` with the one occurrence of `search` in `file` replaced. */
export function replaceIn(
  files: Readonly<Record<string, string>>,
  file: string,
  search: string,
  replacement: string,
): Record<string, string> {
  const text = files[file];
  if (text === undefined || text.split(search).length !== 2) {
    throw new Error(`${file} does not hold "${search}" once`);
  }
  return { ...files, [file]: text.replace(search, replacement) };
}

/** YAML text from its lines, each ended by a line break. */
export const lines = (...each: string[]): string =>
  each.map((line) => `${line}\n`).join('');

/** A small valid model: `model.yaml` and one entity per ID. */
export function tinyModel(
  id: string,
  options: { name?: string; entities?: string[]; manifest?: string } = {},
): Record<string, string> {
  const files: Record<string, string> = {
    'model.yaml':
      `formatVersion: "0.1"\nid: ${id}\nname: ${options.name ?? id}\n` +
      (options.manifest ?? ''),
  };
  for (const entity of options.entities ?? ['thing']) {
    files[`entities/${entity}.yaml`] = lines(
      `id: ${entity}`,
      `name: ${entity}`,
      'attributes:',
      `  - id: ${entity}_no`,
      `    name: ${entity} no`,
      '    type:',
      '      base: integer',
      'keys:',
      '  - id: pk',
      '    kind: primary',
      '    attributes:',
      `      - ${entity}_no`,
    );
  }
  return files;
}

/** An entity file's text with `physical.schema` set to `schema`. */
export const withSchema = (text: string, schema: string): string =>
  text.replace(
    /^physical:$/m,
    lines('physical:', `  schema: ${schema}`).trimEnd(),
  );
