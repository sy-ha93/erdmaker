/** FR-08: a name or a type text in a message keeps this many code points. */
const CITE_LIMIT = 50;

/**
 * `text` as a message quotes it (FR-08): the first 50 code points, and `…`
 * after them when there are more. A lone surrogate is one code point; a
 * pair is never cut. Reads at most 51 code points of the text.
 */
export function cite(text: string): string {
  let points = 0;
  let at = 0;
  while (at < text.length) {
    if (points === CITE_LIMIT) return `${text.slice(0, at)}…`;
    const unit = text.charCodeAt(at);
    const pair =
      unit >= 0xd800 &&
      unit <= 0xdbff &&
      at + 1 < text.length &&
      text.charCodeAt(at + 1) >= 0xdc00 &&
      text.charCodeAt(at + 1) <= 0xdfff;
    at += pair ? 2 : 1;
    points += 1;
  }
  return text;
}

/** The three lines of the header (FR-09), each with its line feed. */
export const header = (modelId: string, dialectId: string): string =>
  `-- erdmaker DDL export\n-- model: ${modelId}\n-- dialect: ${dialectId}\n`;

/** `<객체>` of FR-08 for an entity. */
export const entityObject = (entity: string): string =>
  `entity "${cite(entity)}"`;

/** `<객체>` of FR-08 for an attribute. */
export const attributeObject = (attribute: string, entity: string): string =>
  `attribute "${cite(attribute)}" of entity "${cite(entity)}"`;

/** `<객체>` of FR-08 for a key. */
export const keyObject = (key: string, entity: string): string =>
  `key "${cite(key)}" of entity "${cite(entity)}"`;

/** `<객체>` of FR-08 for a domain (a problem it hands down, FR-05). */
export const domainObject = (domain: string): string =>
  `domain "${cite(domain)}"`;

/** The number of code points of `text`; a lone surrogate is one. */
export function codePoints(text: string): number {
  let points = 0;
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(at + 1);
      if (next >= 0xdc00 && next <= 0xdfff) at += 1;
    }
    points += 1;
  }
  return points;
}

/** Whether `text` holds U+0000 or a lone surrogate, which no DDL can hold (FR-05). */
export function unencodable(text: string): boolean {
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    if (unit === 0) return true;
    if (unit >= 0xdc00 && unit <= 0xdfff) return true;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(at + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      at += 1;
    }
  }
  return false;
}
