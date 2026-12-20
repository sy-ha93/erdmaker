import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type CommandResult,
  type LoadResult,
} from '@erdmaker/core';
import type { Page } from '@playwright/test';
import { readOpfsFiles, type ByteFiles } from './opfs';

/** A folder's files as path → text (F10 appendix G.2: before and after a step). */
export type TextFiles = Record<string, string>;

/** `files` as UTF-8 text; a file that is not UTF-8 fails the test. */
export function asTexts(files: ByteFiles): TextFiles {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  return Object.fromEntries(
    Object.entries(files).map(([path, bytes]) => [
      path,
      decoder.decode(new Uint8Array(bytes)),
    ]),
  );
}

/**
 * `files` as path → their bytes in hexadecimal: `fileChanges` on two of
 * these compares bytes, not decoded text (a BOM or a bad byte counts).
 */
export const asHex = (files: ByteFiles): TextFiles =>
  Object.fromEntries(
    Object.entries(files).map(([path, bytes]) => [
      path,
      Buffer.from(bytes).toString('hex'),
    ]),
  );

/** Every file below the OPFS folder `folder` as path → bytes in hexadecimal. */
export async function opfsHex(page: Page, folder: string): Promise<TextFiles> {
  return asHex(await readOpfsFiles(page, folder));
}

/** Every file below the OPFS folder `folder` as path → text. */
export async function opfsTexts(
  page: Page,
  folder: string,
): Promise<TextFiles> {
  return asTexts(await readOpfsFiles(page, folder));
}

/** What differs between two readings of a folder, each list sorted. */
export interface FileChanges {
  added: string[];
  removed: string[];
  changed: string[];
}

export function fileChanges(before: TextFiles, after: TextFiles): FileChanges {
  const paths = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ].sort();
  const changes: FileChanges = { added: [], removed: [], changed: [] };
  for (const path of paths) {
    if (!(path in before)) changes.added.push(path);
    else if (!(path in after)) changes.removed.push(path);
    else if (before[path] !== after[path]) changes.changed.push(path);
  }
  return changes;
}

/** `files` read by the core as the model folder `dir` (`loadModel` over a memory adapter). */
export function loadTexts(files: TextFiles, dir = ''): Promise<LoadResult> {
  return loadModel(createMemoryFileSystem(files), dir);
}

/** The entity `id` of the model `files` hold, as the core reads it. */
export async function entityIn(files: TextFiles, id: string) {
  const { model } = await loadTexts(files);
  return model.entities.find((item) => item.data.id === id)?.data;
}

/**
 * What the core answers `command` on the model `files` hold (a new editor
 * of it): a test compares the page's refusal with the core's own words.
 */
export async function coreAnswer(
  files: TextFiles,
  command: unknown,
): Promise<CommandResult> {
  const { model } = await loadTexts(files);
  return createEditor(model).execute(command);
}
