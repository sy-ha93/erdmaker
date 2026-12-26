import type { ReadonlyModel } from '@erdmaker/core';
import type { StoppedKind } from '../fs/git';
import { normalizeSegments } from '../fs/path';

/** The notice bands under the top bar (FR-10, appendix D). */
export type NoticeKind =
  | 'dictionary'
  | 'notation'
  | 'reload-error'
  | 'folder-lost'
  | 'model-moved'
  | 'url'
  | 'permission'
  | 'drop-readonly'
  | 'save-failed'
  | 'save-partial'
  | 'external-change'
  | 'merge-stopped';

export const NOTICE_KINDS: readonly NoticeKind[] = [
  'dictionary',
  'notation',
  'reload-error',
  'folder-lost',
  'model-moved',
  'url',
  'permission',
  'drop-readonly',
  'save-failed',
  'save-partial',
  'external-change',
  'merge-stopped',
];

/** A notice and what its text needs. */
export type Notice =
  /** The dictionary entries of `model.yaml` outside the opened folder, as written (FR-03). */
  | { kind: 'dictionary'; paths: string[] }
  | { kind: 'notation' }
  /** Why the folder could not be read again (FR-07). */
  | { kind: 'reload-error'; reason: string }
  | { kind: 'folder-lost' }
  /**
   * The model folder the shown model moved from (FR-07), and the label of
   * the model opened instead, as it was then (P-19).
   */
  | { kind: 'model-moved'; from: string; to: string }
  /** What the address pointed to that is not there (FR-09). */
  | { kind: 'url'; target: 'model' | 'area' | 'entity' }
  /** The folder could not be written: the permission was not given (F10 FR-05). */
  | { kind: 'permission' }
  /** A dropped folder cannot be made writable (F10 FR-05). */
  | { kind: 'drop-readonly' }
  /** A write changed nothing and failed: "다시 시도" (F10 FR-06). */
  | { kind: 'save-failed'; reason: string }
  /** A write stopped halfway; the folder was read again (F10 FR-06). */
  | { kind: 'save-partial'; reason: string }
  /** The folder changed outside and the undo history was cleared (F10 FR-07). */
  | { kind: 'external-change' }
  /** Git stopped in a merge that waits to be settled (merge-screen FR-01). */
  | { kind: 'merge-stopped'; what: StoppedKind };

/** How much of an error's text a band shows (F10 appendix E.2 `<이유>`). */
export const REASON_LENGTH = 200;

/**
 * C0 and C1 controls, DEL, the line and paragraph separators, the
 * bidirectional controls and (with `u`) lone surrogates: what could break
 * or turn a band's line (as the CLI's one-line rule).
 */
const LINE_BREAKING =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069\ud800-\udfff]/gu;
const SHORT_ESCAPES: Readonly<Record<string, string>> = {
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
};

/**
 * The `<이유>` of a band (F10 appendix E.2): the error's `message`, else the
 * value as text, its first 200 code points, with what would break the line
 * written as a visible escape. Never throws.
 */
export function noticeReason(error: unknown): string {
  let text: string;
  try {
    text = error instanceof Error ? String(error.message) : String(error);
  } catch {
    return 'unknown error';
  }
  const cut = [...text].slice(0, REASON_LENGTH).join('');
  return cut.replace(
    LINE_BREAKING,
    (char) =>
      SHORT_ESCAPES[char] ?? `\\u{${char.codePointAt(0)!.toString(16)}}`,
  );
}

/**
 * The bands that last until another model or folder opens (F10 FR-16):
 * those of the model left go; the folder's stay.
 */
const MODEL_BANDS = new Set<NoticeKind>([
  'save-failed',
  'save-partial',
  'external-change',
  'drop-readonly',
]);

/** `notices` less the bands of the model left (F10 FR-16 수명). */
export function leftModelNotices(notices: readonly Notice[]): Notice[] {
  return notices.filter((notice) => !MODEL_BANDS.has(notice.kind));
}

/** `notices` with `notice` shown: one band per kind, a new one in place of the old. */
export function showNotice(
  notices: readonly Notice[],
  notice: Notice,
): Notice[] {
  const at = notices.findIndex((item) => item.kind === notice.kind);
  if (at < 0) return [...notices, notice];
  const next = [...notices];
  next[at] = notice;
  return next;
}

/** `notices` without the band of `kind`. */
export function closeNotice(
  notices: readonly Notice[],
  kind: NoticeKind,
): Notice[] {
  return notices.filter((item) => item.kind !== kind);
}

/**
 * The `dictionaries` entries of the model that point outside the opened
 * folder: the model folder joined with the entry, normalized, starts with
 * `..` (FR-03). The core reads them as empty there.
 */
export function outsideDictionaries(model: ReadonlyModel): string[] {
  const entries = model.manifest?.data.dictionaries;
  if (!Array.isArray(entries)) return [];
  return entries.filter(
    (entry) =>
      typeof entry === 'string' &&
      normalizeSegments(
        model.dir === '' ? entry : `${model.dir}/${entry}`,
      )[0] === '..',
  );
}

/**
 * The bands a model read brings (FR-03 dictionaries, FR-06 IDEF1X), less the
 * kinds the user closed while this folder is open.
 */
export function modelNotices(
  model: ReadonlyModel,
  closed: ReadonlySet<NoticeKind>,
): Notice[] {
  const notices: Notice[] = [];
  const paths = outsideDictionaries(model);
  if (paths.length > 0 && !closed.has('dictionary')) {
    notices.push({ kind: 'dictionary', paths });
  }
  if (model.manifest?.data.notation === 'idef1x' && !closed.has('notation')) {
    notices.push({ kind: 'notation' });
  }
  return notices;
}

/** `notices` with the model's bands replaced by those of a newly read model. */
export function withModelNotices(
  notices: readonly Notice[],
  fromModel: readonly Notice[],
): Notice[] {
  let next: Notice[] = notices.filter(
    (item) => item.kind !== 'dictionary' && item.kind !== 'notation',
  );
  for (const notice of fromModel) next = showNotice(next, notice);
  return next;
}
