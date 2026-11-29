import { expect } from 'vitest';
import { errorCount } from '../command/changes.js';
import { createEditor } from '../command/editor.js';
import type { CommandResult, Editor, RejectionCode } from '../command/types.js';
import { writeChanges } from '../command/write-changes.js';
import { loadModel } from '../model/load.js';
import { serializeItem } from '../model/serialize-item.js';
import { serializeModel } from '../model/serialize.js';
import { joinPath } from '../fs/path.js';
import type { Model, ReadonlyModel } from '../model/types.js';
import { adapterFiles, deepFreeze, snapshotOf } from './editing.js';
import type { Files } from './example.js';
import {
  recordingFileSystem,
  type RecordingFileSystem,
} from './recording-fs.js';

/**
 * The dictionary scenarios of F05 (plan section 2, "제약"): an editor of a
 * deep-frozen start model, the adapter that holds the files of the model
 * last saved, and that model. Each of the four helpers runs one command
 * and asserts what its case asserts.
 */
export interface Session {
  readonly fs: RecordingFileSystem;
  readonly editor: Editor;
  /** The model whose files the adapter holds: the start, then each save. */
  saved: ReadonlyModel;
  /** The folder the model was loaded from. */
  readonly dir: string;
}

/** `files` loaded from a recording adapter, the model deep-frozen, and an editor of it. */
export async function openFiles(
  files: Files,
  options: { dir?: string; reservedFiles?: readonly string[] } = {},
): Promise<Session> {
  const fs = recordingFileSystem(files);
  const dir = options.dir ?? '';
  const model = deepFreeze((await loadModel(fs, dir)).model);
  const editor = createEditor(
    model,
    options.reservedFiles ? { reservedFiles: options.reservedFiles } : {},
  );
  return { fs, editor, saved: model, dir };
}

/**
 * A hand-made model, deep-frozen, with an editor; the adapter holds the
 * files `serializeModel` gives for it, or `files` when given (a model
 * whose items break the schema), and its manifest. A model without one
 * gets the empty model's manifest (the dictionary folder stays
 * `dictionary`), so its files load back.
 */
export function openModel(
  given: Model,
  options: { files?: Files; reservedFiles?: readonly string[] } = {},
): Session {
  const model: Model = given.manifest
    ? given
    : {
        ...given,
        manifest: {
          file: joinPath(given.dir, 'model.yaml'),
          data: { formatVersion: '0.1', id: 'm', name: 'M' },
        },
      };
  let files = options.files;
  if (!files) {
    files = {};
    for (const one of serializeModel(model)) files[one.file] = one.text;
  } else {
    const manifest = model.manifest!;
    files = {
      ...files,
      [manifest.file]: serializeItem(manifest.file, manifest.data, 'model'),
    };
  }
  const fs = recordingFileSystem(files);
  deepFreeze(model);
  const editor = createEditor(
    model,
    options.reservedFiles ? { reservedFiles: options.reservedFiles } : {},
  );
  return { fs, editor, saved: model, dir: model.dir };
}

/** Every item of `model` with its file: the six lists (the manifest is never saved). */
function itemsByFile(model: ReadonlyModel): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const list of [
    model.entities,
    model.relationships,
    model.subtypes,
    model.subjectAreas,
    model.layouts,
    model.dictionaries,
  ] as const) {
    for (const item of list) out.set(item.file, item);
  }
  return out;
}

/** The files whose item object differs between the two models, and those only `before` has. */
function differing(
  before: ReadonlyModel,
  after: ReadonlyModel,
): { written: string[]; removed: string[] } {
  const old = itemsByFile(before);
  const next = itemsByFile(after);
  const written: string[] = [];
  for (const [file, item] of next)
    if (old.get(file) !== item) written.push(file);
  const removed: string[] = [];
  for (const file of old.keys()) if (!next.has(file)) removed.push(file);
  const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    written: written.sort(byCodeUnit),
    removed: removed.sort(byCodeUnit),
  };
}

type Done = Extract<CommandResult, { ok: true }>;

/**
 * A changed success (`changed`): `ok`, a new model, `canUndo`; with a
 * clean start no issue; `undo` gives the start model and `redo` the middle
 * one, both `toBe`. Then the save: `written` and `removed` are the files
 * whose item object differs, every other file keeps its bytes, and the
 * files read back with `loadModel` have no issue (with a clean start) and
 * serialize as the model does. The session's `saved` moves to the result.
 */
export async function changed(
  session: Session,
  command: unknown,
): Promise<Done> {
  const { editor, fs } = session;
  const start = editor.model;
  const clean = editor.issues.length === 0;
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  const middle = editor.model;
  expect(middle).not.toBe(start);
  expect(result.model).toBe(middle);
  expect(editor.canUndo).toBe(true);
  expect(editor.canRedo).toBe(false);
  if (clean) expect(result.issues).toEqual([]);
  expect(editor.undo().ok).toBe(true);
  expect(editor.model).toBe(start);
  expect(editor.redo().ok).toBe(true);
  expect(editor.model).toBe(middle);

  const expected = differing(session.saved, middle);
  const files = await adapterFiles(fs);
  fs.clear();
  expect(await writeChanges(fs, session.saved, middle)).toEqual(expected);
  const after = await adapterFiles(fs);
  const touched = new Set([...expected.written, ...expected.removed]);
  for (const [file, text] of files) {
    if (!touched.has(file)) expect(after.get(file), file).toBe(text);
  }
  for (const file of expected.removed)
    expect(after.has(file), file).toBe(false);
  const reloaded = await loadModel(fs, session.dir);
  if (clean) expect(reloaded.issues).toEqual([]);
  expect(serializeModel(reloaded.model)).toEqual(serializeModel(middle));
  session.saved = middle;
  return result;
}

/**
 * An unchanged success (`unchanged`): `ok`, the model the very one before,
 * `canUndo` and `canRedo` as they were (no history step), and a save
 * writes and removes nothing.
 */
export async function unchanged(
  session: Session,
  command: unknown,
): Promise<Done> {
  const { editor, fs } = session;
  const start = editor.model;
  const issues = editor.issues;
  const canUndo = editor.canUndo;
  const canRedo = editor.canRedo;
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  expect(result.model).toBe(start);
  expect(editor.model).toBe(start);
  expect(editor.issues).toBe(issues);
  expect(editor.canUndo).toBe(canUndo);
  expect(editor.canRedo).toBe(canRedo);
  fs.clear();
  expect(await writeChanges(fs, session.saved, editor.model)).toEqual({
    written: [],
    removed: [],
  });
  return result;
}

type Refused = Extract<CommandResult, { ok: false }>;

/**
 * A refusal (`refused`): its code and whole message, the model the very
 * one before, `canUndo`, `canRedo` and `issues` as they were.
 */
export function refused(
  session: Session,
  command: unknown,
  code: RejectionCode,
  message: string,
): Refused {
  const { editor } = session;
  const start = editor.model;
  const issues = editor.issues;
  const canUndo = editor.canUndo;
  const canRedo = editor.canRedo;
  const result = editor.execute(command);
  expect(result.ok).toBe(false);
  const refusal = result as Refused;
  expect({ code: refusal.code, message: refusal.message }).toEqual({
    code,
    message,
  });
  expect(editor.model).toBe(start);
  expect(editor.issues).toBe(issues);
  expect(editor.canUndo).toBe(canUndo);
  expect(editor.canRedo).toBe(canRedo);
  return refusal;
}

/**
 * A success on a start model whose items break the schema
 * (`changedBroken`, AC-10): history as `changed` has it, no more errors
 * than before, `kept` asserting the values that must stay where they
 * were, and the save writing exactly `bytes` (file → text). No reload is
 * compared: `loadModel` leaves such a file out.
 */
export async function changedBroken(
  session: Session,
  command: unknown,
  kept: (model: ReadonlyModel) => void,
  bytes: Readonly<Record<string, string>>,
): Promise<Done> {
  const { editor, fs } = session;
  const start = editor.model;
  const before = errorCount(editor.issues);
  const snapshot = snapshotOf(start);
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  const middle = editor.model;
  expect(middle).not.toBe(start);
  expect(editor.canUndo).toBe(true);
  expect(errorCount(result.issues)).toBeLessThanOrEqual(before);
  expect(snapshotOf(start)).toEqual(snapshot);
  kept(middle);
  expect(editor.undo().ok).toBe(true);
  expect(editor.model).toBe(start);
  expect(editor.redo().ok).toBe(true);
  expect(editor.model).toBe(middle);
  fs.clear();
  const saved = await writeChanges(fs, session.saved, middle);
  expect(saved.written).toEqual(Object.keys(bytes).sort());
  for (const [file, text] of Object.entries(bytes)) {
    expect(await fs.readText(file), file).toBe(text);
  }
  session.saved = middle;
  return result;
}
