import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/** `packages/mcp/src` on disk. */
const SRC = fileURLToPath(new URL('./', import.meta.url));

/** Allowed in every product file. */
const EVERYWHERE = new Set(['@erdmaker/core', '@modelcontextprotocol/server']);

/** Allowed only in the files named (paths relative to `src`). FR-13 1. */
const ONLY_IN: Record<string, readonly string[]> = {
  '@modelcontextprotocol/server/stdio': ['bin.ts', 'main.ts'],
  '@erdmaker/core/node': ['bin.ts', 'main.ts'],
  'node:fs/promises': ['bin.ts', 'main.ts'],
  'node:path': ['bin.ts', 'main.ts'],
  'node:process': ['bin.ts', 'main.ts'],
  'node:crypto': ['random.ts'],
  'ajv/dist/2020.js': ['schemas/check.ts'],
};

/** The changeset module takes the core and itself only (decision 28). */
const CHANGESET = 'changeset/';

/** Every import, re-export and `import()` of a source text; `null` for an `import()` of no literal. */
function specifiers(text: string): (string | null)[] {
  const found: (string | null)[] = [];
  const patterns = [
    // A statement that starts a line with import or export and reaches
    // `from` with no quote or `;` on the way (a `from` in a text is not one).
    /^[ \t]*(?:import|export)\b[^;'"]*?\bfrom\s*(['"])([^'"]*)\1/gm,
    /^[ \t]*import\s*(['"])([^'"]*)\1/gm,
    /\bimport\s*\(\s*(?:(['"])([^'"]*)\1)?/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) found.push(match[2] ?? null);
  }
  return found;
}

/** What is wrong with the imports of the product file `file` (relative to `src`). */
function importProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const inChangeset = file.startsWith(CHANGESET);
  for (const specifier of specifiers(text)) {
    if (specifier === null) {
      problems.push(`${file}: import() of something other than a literal`);
      continue;
    }
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const target = posix.normalize(
        posix.join(posix.dirname(file), specifier),
      );
      if (target.startsWith('../')) {
        problems.push(`${file}: ${specifier} is outside src`);
      } else if (inChangeset && !target.startsWith(CHANGESET)) {
        problems.push(`${file}: ${specifier} is outside src/changeset`);
      }
      continue;
    }
    if (inChangeset) {
      if (specifier !== '@erdmaker/core') {
        problems.push(`${file}: ${specifier} in the changeset module`);
      }
      continue;
    }
    if (EVERYWHERE.has(specifier)) continue;
    if (ONLY_IN[specifier]?.includes(file)) continue;
    problems.push(`${file}: ${specifier} is not allowed here`);
  }
  return problems;
}

/** Product files: every `.ts` under `src` but the tests, as paths relative to `src`. */
function productFiles(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .map((path) => path.split('\\').join('/'))
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
    .sort();
}

const read = (file: string) => readFileSync(`${SRC}${file}`, 'utf8');

/** The product files whose text holds `needle`. */
const holding = (needle: string) =>
  productFiles().filter((file) => read(file).includes(needle));

describe('AC-03 코어만 부르는 것: 가져오기와 쓰는 길 (FR-13의 1·2)', () => {
  test('finds the product files of the changeset module', () => {
    expect(productFiles()).toEqual(
      expect.arrayContaining([
        'changeset/envelope.ts',
        'changeset/ids.ts',
        'changeset/index.ts',
        'changeset/paths.ts',
        'changeset/record.ts',
        'changeset/run.ts',
        'changeset/save.ts',
        'changeset/store.ts',
        'changeset/types.ts',
        'changeset/util.ts',
        'index.ts',
      ]),
    );
  });

  test('every import of every product file is on the allow list', () => {
    const problems = productFiles().flatMap((file) =>
      importProblems(file, read(file)),
    );
    expect(problems).toEqual([]);
  });

  test('there is no src/testing folder', () => {
    expect(existsSync(`${SRC}testing`)).toBe(false);
  });

  test('.writeText( and .remove( only in src/changeset/store.ts', () => {
    expect(holding('.writeText(')).toEqual(['changeset/store.ts']);
    expect(holding('.remove(')).toEqual(['changeset/store.ts']);
  });

  test('writeChanges( only in src/changeset/save.ts', () => {
    expect(holding('writeChanges(')).toEqual(['changeset/save.ts']);
  });

  test.each([
    'slugify',
    'serializeModel',
    'writeModel',
    'importDdl',
    "'yaml'",
    '"yaml"',
    'console.log',
    'node:child_process',
  ])('%s is in no product file', (needle) => {
    expect(holding(needle)).toEqual([]);
  });
});

describe('가져오기 판정기 자체의 시험', () => {
  test('reads imports, re-exports, side-effect imports and import()', () => {
    expect(
      specifiers(
        [
          "import { a } from '@erdmaker/core';",
          'import type {',
          '  B,',
          '} from "./b.js";',
          "import './side.js';",
          "export { c } from '../c.js';",
          "export * from 'yaml';",
          "const d = await import('node:child_process');",
          'const e = await import(name);',
        ].join('\n'),
      ),
    ).toEqual([
      '@erdmaker/core',
      './b.js',
      '../c.js',
      'yaml',
      './side.js',
      'node:child_process',
      null,
    ]);
  });

  test.each([
    ['tools/read.ts', "import Ajv from 'ajv';", 'ajv is not allowed here'],
    [
      'schemas/common.ts',
      "import { Ajv2020 } from 'ajv/dist/2020.js';",
      'ajv/dist/2020.js is not allowed here',
    ],
    [
      'server.ts',
      "import { randomBytes } from 'node:crypto';",
      'node:crypto is not allowed here',
    ],
    [
      'server.ts',
      "import { serveStdio } from '@modelcontextprotocol/server/stdio';",
      '@modelcontextprotocol/server/stdio is not allowed here',
    ],
    [
      'model.ts',
      "import { createNodeFileSystem } from '@erdmaker/core/node';",
      '@erdmaker/core/node is not allowed here',
    ],
    ['text.ts', "export * from 'yaml';", 'yaml is not allowed here'],
    [
      'errors.ts',
      "const p = await import('node:child_process');",
      'node:child_process is not allowed here',
    ],
    [
      'errors.ts',
      'const p = await import(name);',
      'import() of something other than a literal',
    ],
    [
      'index.ts',
      "import { memoryFs } from '../testing/files.js';",
      '../testing/files.js is outside src',
    ],
    [
      'changeset/store.ts',
      "import { oneLine } from '../text.js';",
      '../text.js is outside src/changeset',
    ],
    [
      'changeset/store.ts',
      "import type { McpServer } from '@modelcontextprotocol/server';",
      '@modelcontextprotocol/server in the changeset module',
    ],
    [
      'changeset/store.ts',
      "import { join } from 'node:path';",
      'node:path in the changeset module',
    ],
  ])('%s: %s is refused', (file, text, problem) => {
    expect(importProblems(file, text)).toEqual([`${file}: ${problem}`]);
  });

  test.each([
    ['bin.ts', "import { stat } from 'node:fs/promises';"],
    [
      'main.ts',
      "import { serveStdio } from '@modelcontextprotocol/server/stdio';",
    ],
    ['random.ts', "import { randomBytes } from 'node:crypto';"],
    ['schemas/check.ts', "import { Ajv2020 } from 'ajv/dist/2020.js';"],
    [
      'tools/read.ts',
      "import { McpServer } from '@modelcontextprotocol/server';",
    ],
    ['tools/read.ts', "import { x } from '../changeset/index.js';"],
    ['changeset/run.ts', "import { createEditor } from '@erdmaker/core';"],
    ['changeset/run.ts', "import { checkRecord } from './record.js';"],
  ])('%s: %s is allowed', (file, text) => {
    expect(importProblems(file, text)).toEqual([]);
  });
});
