// Copied from the core, which does not export them (`packages/core/src/fs/path.ts`,
// `packages/core/src/compare.ts`); `store.test.ts` holds them to the core's answers.
// Kept inside this folder so the folder can move to the core as one (decision 28).

/**
 * Normalizes a `/`-separated relative path: drops empty and `.` segments and
 * resolves `..` against earlier segments. A `..` that has nothing to cancel
 * stays at the front.
 */
function normalizePath(path: string): string {
  const out: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..' && out.length > 0 && out[out.length - 1] !== '..') {
      out.pop();
    } else {
      out.push(segment);
    }
  }
  return out.join('/');
}

export function joinPath(...parts: string[]): string {
  return normalizePath(parts.join('/'));
}

/** Code unit order, as `<` compares strings. */
export const compareCodeUnits = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;
