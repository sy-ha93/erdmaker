/** The id pattern of the format; a changeset id is a file name without `.json` (decision 6). */
export const CHANGESET_ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;

export function isChangesetId(id: string): boolean {
  return CHANGESET_ID.test(id);
}

/** `YYYY-MM-DDTHH:MM:SSZ` in UTC: the form of `createdAt` and `updatedAt`. */
export function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** `<YYYYMMDD>t<HHMMSS>z-`: what a new changeset id starts with (FR-03). */
export function changesetIdPrefix(date: Date): string {
  const stamp = formatTimestamp(date);
  return `${stamp.slice(0, 10).replaceAll('-', '')}t${stamp
    .slice(11, 19)
    .replaceAll(':', '')}z-`;
}
