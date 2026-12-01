import type { ChangesetAuthor } from './changeset/index.js';

type Info = { name?: unknown; version?: unknown };

const isInfo = (value: unknown): value is Info =>
  typeof value === 'object' && value !== null;

/**
 * The client of a call, for the `author` of a new changeset (FR-03): the
 * client info in the request's envelope (protocol 2026-07-28) when there is
 * one, else the client info of `initialize` (2025). A value that is not a
 * string is left out; with neither, no key.
 */
export function clientAuthor(
  envelope: unknown,
  legacy: { name?: string; version?: string } | undefined,
): Pick<ChangesetAuthor, 'client' | 'clientVersion'> {
  const source: Info | undefined = isInfo(envelope) ? envelope : legacy;
  const author: Pick<ChangesetAuthor, 'client' | 'clientVersion'> = {};
  if (typeof source?.name === 'string') author.client = source.name;
  if (typeof source?.version === 'string') {
    author.clientVersion = source.version;
  }
  return author;
}
