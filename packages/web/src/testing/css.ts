import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `packages/web/src`. */
export const srcDir = join(fileURLToPath(new URL('.', import.meta.url)), '..');

/** The screen's stylesheet as written. */
export const styles = readFileSync(join(srcDir, 'styles.css'), 'utf8');

/** The first `:root { … }` of the stylesheet: the tokens. */
export const rootBlock = /:root \{([^}]*)\}/.exec(styles)?.[1] ?? '';

/**
 * The style rules of a stylesheet, comments left out: [selector, body]. A
 * block at-rule (`@media`, `@container`, `@supports`) is entered: its rules
 * come as their own, each with its own selector (the at-rule's head is in
 * none of them). A statement at-rule (`@import …;`) is skipped. A style
 * rule's body holds no block of its own (the stylesheet does not nest).
 */
export function parseRules(css: string): (readonly [string, string])[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found: (readonly [string, string])[] = [];
  let head = '';
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '{') {
      const selector = head.trim();
      head = '';
      // An at-rule's block: read on inside it.
      if (selector.startsWith('@')) continue;
      const end = text.indexOf('}', at + 1);
      if (end < 0) break;
      found.push([selector, text.slice(at + 1, end)]);
      at = end;
    } else if (char === '}' || char === ';') {
      // An at-rule's block ends, or a statement at-rule does.
      head = '';
    } else {
      head += char;
    }
  }
  return found;
}

/** Every rule of the stylesheet but `:root` (`parseRules`). */
export const rules = parseRules(styles).filter(
  ([selector]) => !selector.endsWith(':root'),
);

/** A declaration's value in a rule's body, or `undefined`. */
export const declared = (body: string, property: RegExp) =>
  new RegExp(`(?:^|[;\\s])${property.source}:\\s*([^;]+);`, 'i').exec(
    body,
  )?.[1];

/** The body of the rule whose selector is exactly `selector` (`''` if none). */
export const ruleOf = (selector: string) =>
  rules.find(([found]) => found === selector)?.[1] ?? '';

/** The selectors of a rule's list, one by one (`.a,\n.b` → `.a`, `.b`). */
export const selectorsOf = (selector: string) =>
  selector.split(',').map((one) => one.trim());

/** The bodies of every rule whose list holds `selector`, in order. */
export const bodiesOf = (selector: string) =>
  rules
    .filter(([found]) => selectorsOf(found).includes(selector))
    .map(([, body]) => body);

/** A property's last value over every rule whose list holds `selector`. */
export const valueOf = (selector: string, property: RegExp) =>
  bodiesOf(selector)
    .map((body) => declared(body, property))
    .filter((value) => value !== undefined)
    .at(-1);
