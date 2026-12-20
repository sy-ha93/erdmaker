import {
  FileNotFoundError,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';

/**
 * The disk text record (FR-07, decision 14): what the screen last read or
 * wrote at each path of the model on screen. A text is the file's text, and
 * `null` is "no file there".
 */
export type DiskText = string | null;

/**
 * The texts one piece of work read (a first read, a reload, a conflict
 * check): its own record, which only becomes the record when that work is
 * applied (appendix I.1 "디스크 글 기록").
 */
export class Reading {
  readonly texts = new Map<string, DiskText>();
}

/**
 * `inner` noting each `readText` in `reading`: the text, or `null` for a
 * file not found. Only reads go through here, and only the model read
 * (`loadModel`) is given it: the folder search reads other models, and
 * `writeChanges` reads on its own (analysis R2).
 */
export function readingFileSystem(
  inner: FileSystemAdapter,
  reading: Reading,
): FileSystemAdapter {
  return {
    async readText(path) {
      try {
        const text = await inner.readText(path);
        reading.texts.set(path, text);
        return text;
      } catch (error) {
        if (error instanceof FileNotFoundError) reading.texts.set(path, null);
        throw error;
      }
    },
    list: (path) => inner.list(path),
    writeText: (path, text) => inner.writeText(path, text),
    remove: (path) => inner.remove(path),
  };
}

/** The committed record of the model on screen. */
export interface DiskRecord {
  /** The text at `path`; `null` when there is none or nothing is known. */
  get(path: string): DiskText;
  /** Becomes what `reading` read: a first read or a reload applied. */
  replace(reading: Reading): void;
  /** A successful save: what it wrote, read and removed. */
  saved(texts: ReadonlyMap<string, DiskText>): void;
}

export function createDiskRecord(reading?: Reading): DiskRecord {
  let texts = new Map(reading?.texts);
  return {
    get: (path) => texts.get(path) ?? null,
    replace(next) {
      texts = new Map(next.texts);
    },
    saved(written) {
      for (const [path, text] of written) texts.set(path, text);
    },
  };
}

/** The model's six lists of items, one file each; the manifest aside. */
export const ITEM_LISTS = [
  'entities',
  'relationships',
  'subtypes',
  'subjectAreas',
  'layouts',
  'dictionaries',
] as const;

/** The files of the model's items: the manifest and the six lists. */
export function modelFiles(model: ReadonlyModel): Set<string> {
  const files = new Set<string>();
  if (model.manifest !== undefined) files.add(model.manifest.file);
  for (const list of ITEM_LISTS) {
    for (const item of model[list]) files.add(item.file);
  }
  return files;
}

/**
 * Whether a reload read something the screen did not write (FR-07 2번): a
 * text of `reading` that differs from the record, a file of the model on
 * screen (`shown`) the record holds a text for that was not read this time,
 * or the read model's files not being those of the model on screen.
 */
export function isOutsideChange(
  record: DiskRecord,
  reading: Reading,
  shown: ReadonlyModel,
  read: ReadonlyModel,
): boolean {
  for (const [path, text] of reading.texts) {
    if (record.get(path) !== text) return true;
  }
  const before = modelFiles(shown);
  for (const path of before) {
    if (record.get(path) !== null && !reading.texts.has(path)) return true;
  }
  const after = modelFiles(read);
  if (after.size !== before.size) return true;
  for (const path of after) if (!before.has(path)) return true;
  return false;
}
