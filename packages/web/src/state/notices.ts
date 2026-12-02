import type { ReadonlyModel } from '@erdmaker/core';
import { normalizeSegments } from '../fs/path';

/** The notice bands under the top bar (FR-10, appendix D). */
export type NoticeKind =
  | 'dictionary'
  | 'notation'
  | 'reload-error'
  | 'folder-lost'
  | 'model-moved'
  | 'url';

export const NOTICE_KINDS: readonly NoticeKind[] = [
  'dictionary',
  'notation',
  'reload-error',
  'folder-lost',
  'model-moved',
  'url',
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
  | { kind: 'url'; target: 'model' | 'area' | 'entity' };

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
