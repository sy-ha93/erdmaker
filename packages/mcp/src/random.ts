import { randomBytes } from 'node:crypto';

/** Six hex digits from three random bytes: the default end of a changeset id (FR-03). */
export function randomHex6(): string {
  return randomBytes(3).toString('hex');
}
