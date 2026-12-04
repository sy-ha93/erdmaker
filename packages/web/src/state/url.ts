/**
 * The address (FR-09, appendix B): `#/m/<model>[/all | /area/<id>][/table/<id>]`.
 * The whole model's tab is `'*'` in the state and `/all` here (P-04); this
 * file is the one place they meet.
 */

/** The tab of the whole model in the state (P-04). */
const ALL = '*';

/** An address that parsed: the model folder, maybe a tab, maybe an entity. */
export interface Address {
  /** The model folder, `''` for the opened folder itself. */
  model: string;
  /** An area ID or `'*'`, when the address names a tab. */
  tab?: string;
  entity?: string;
}

/** No address (`''`, `#`, `#/`), a wrong one, or one that parsed. */
export type ParsedAddress =
  { kind: 'none' } | { kind: 'wrong' } | { kind: 'address'; address: Address };

const ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;
/** What `encodeURIComponent` leaves or makes: unreserved, `!'()*` and `%XX`. */
const MODEL = /^(?:[A-Za-z0-9\-_.~!'()*]|%[0-9A-Fa-f]{2})+$/;

/** Reads the address in `hash` (appendix B). */
export function parseAddress(hash: string): ParsedAddress {
  if (hash === '' || hash === '#' || hash === '#/') return { kind: 'none' };
  if (!hash.startsWith('#/m/')) return { kind: 'wrong' };
  let rest = hash.slice('#/m/'.length);
  if (rest.endsWith('/')) rest = rest.slice(0, -1);
  const parts = rest.split('/');
  const encoded = parts.shift() ?? '';
  if (!MODEL.test(encoded)) return { kind: 'wrong' };
  let model: string;
  try {
    model = encoded === '.' ? '' : decodeURIComponent(encoded);
  } catch {
    return { kind: 'wrong' };
  }
  const address: Address = { model };
  if (parts[0] === 'all') {
    address.tab = ALL;
    parts.shift();
  } else if (parts[0] === 'area') {
    if (parts[1] === undefined || !ID.test(parts[1])) return { kind: 'wrong' };
    address.tab = parts[1];
    parts.splice(0, 2);
  }
  if (parts[0] === 'table') {
    if (parts[1] === undefined || !ID.test(parts[1])) return { kind: 'wrong' };
    address.entity = parts[1];
    parts.splice(0, 2);
  }
  return parts.length === 0 ? { kind: 'address', address } : { kind: 'wrong' };
}

/** The address of a model, its open tab and its selected entity; always with the tab (appendix B). */
export function formatAddress(
  model: string,
  tab: string,
  entity?: string,
): string {
  const folder = model === '' ? '.' : encodeURIComponent(model);
  const view = tab === ALL ? '/all' : `/area/${tab}`;
  return `#/m/${folder}${view}${entity === undefined ? '' : `/table/${entity}`}`;
}
