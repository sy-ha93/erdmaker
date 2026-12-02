import { exampleFiles } from '../../../core/src/testing/example.ts';

/** The example model's files (path → text), read from the repository, in path order. */
export const example = (): Record<string, string> => exampleFiles();

export { lines, replaceIn, tinyModel, under } from './model-text';
