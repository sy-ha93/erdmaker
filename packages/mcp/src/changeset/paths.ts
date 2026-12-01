import { joinPath } from './util.js';

/** The folder of a model's changesets. */
export function changesetsDir(modelDir: string): string {
  return joinPath(modelDir, '.erdmaker/changesets');
}

/** `<model>/.erdmaker/changesets/<id>.json` (FR-03). */
export function changesetPath(modelDir: string, id: string): string {
  return joinPath(changesetsDir(modelDir), `${id}.json`);
}

/** `<model>/.erdmaker/.gitignore` (decision 8). */
export function gitignorePath(modelDir: string): string {
  return joinPath(modelDir, '.erdmaker/.gitignore');
}
