import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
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

/**
 * Every module a source text names, as TypeScript reads them: imports,
 * re-exports, `import x = require()`, `import()` and `require()` of a
 * literal, and triple-slash references; then `null` for each `import(` of
 * anything but a literal.
 */
function specifiers(text: string): (string | null)[] {
  const info = ts.preProcessFile(text, true, true);
  const found: (string | null)[] = [
    ...info.importedFiles,
    ...info.referencedFiles,
    ...info.typeReferenceDirectives,
  ].map((file) => file.fileName);
  const nonLiteral = text.match(/\bimport\s*\(\s*(?![\s'"])/g) ?? [];
  return [...found, ...nonLiteral.map(() => null)];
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

/** A TypeScript source that is not a test or a declaration file. */
function isProductFile(path: string): boolean {
  return (
    /\.(ts|mts|cts|tsx)$/.test(path) &&
    !/\.test\.(ts|mts|cts|tsx)$/.test(path) &&
    !/\.d\.(ts|mts|cts)$/.test(path)
  );
}

/** Where the writing names may appear (FR-13 2). */
const ONLY_WRITES_IN: Record<string, string> = {
  writeChanges: 'changeset/save.ts',
  writeText: 'changeset/store.ts',
  remove: 'changeset/store.ts',
};

/** Node's globals: only the entry files may reach the process (FR-12, FR-13 1). */
const NODE_GLOBALS = new Set([
  'process',
  'Buffer',
  'require',
  'getBuiltinModule',
  'fetch',
]);
const ENTRY_FILES = ['bin.ts', 'main.ts'];

/** Every identifier and every string literal value of a source text, read by the TypeScript parser. */
function namesOf(file: string, text: string): Set<string> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) names.add(node.text);
    else if (ts.isStringLiteralLike(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** What is wrong with the names the product file `file` uses (FR-13 2, FR-12). */
function nameProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  const names = namesOf(file, text);
  for (const [name, place] of Object.entries(ONLY_WRITES_IN)) {
    if (names.has(name) && file !== place) {
      problems.push(`${file}: ${name} only in ${place}`);
    }
  }
  if (!ENTRY_FILES.includes(file) || file.startsWith(CHANGESET)) {
    for (const name of NODE_GLOBALS) {
      if (names.has(name))
        problems.push(`${file}: ${name} is not allowed here`);
    }
  }
  return problems;
}

/** Product files: every `.ts` under `src` but the tests, as paths relative to `src`. */
function productFiles(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .map((path) => path.split('\\').join('/'))
    .filter(isProductFile)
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

  test('writeText and remove only in src/changeset/store.ts, writeChanges only in src/changeset/save.ts, no Node global outside the entry files', () => {
    const problems = productFiles().flatMap((file) =>
      nameProblems(file, read(file)),
    );
    expect(problems).toEqual([]);
    expect(holding('writeChanges(')).toEqual(['changeset/save.ts']);
    expect(holding('.writeText(')).toEqual(['changeset/store.ts']);
    expect(holding('.remove(')).toEqual(['changeset/store.ts']);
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
      './side.js',
      '../c.js',
      'yaml',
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

  test.each([
    [
      'errors.ts',
      "import x = require('node:fs');",
      'node:fs is not allowed here',
    ],
    [
      'errors.ts',
      "import { a /* ' */, b } from 'node:fs';",
      'node:fs is not allowed here',
    ],
    [
      'errors.ts',
      "export { a as 'b' } from 'node:fs';",
      'node:fs is not allowed here',
    ],
    [
      'errors.ts',
      'export {\n  // a quote: \'\n  a,\n} from "node:fs";',
      'node:fs is not allowed here',
    ],
    [
      'errors.ts',
      "const fs = require('node:fs');",
      'node:fs is not allowed here',
    ],
    ['errors.ts', '/// <reference types="node" />', 'node is not allowed here'],
  ])(
    'a bypass of the import reader is caught: %s %s',
    (file, text, problem) => {
      expect(importProblems(file, text)).toContain(`${file}: ${problem}`);
    },
  );

  test.each(['x.mts', 'x.cts', 'x.tsx', 'changeset/x.mts', 'x.ts'])(
    '%s is a product file',
    (path) => {
      expect(isProductFile(path)).toBe(true);
    },
  );

  test.each(['x.test.ts', 'x.test.mts', 'x.d.ts', 'x.js', 'x.json'])(
    '%s is not a product file',
    (path) => {
      expect(isProductFile(path)).toBe(false);
    },
  );

  test.each([
    [
      'tools/apply.ts',
      "import { writeChanges as wc } from '@erdmaker/core';",
      'writeChanges only in changeset/save.ts',
    ],
    [
      'tools/apply.ts',
      'const { writeText } = fs;',
      'writeText only in changeset/store.ts',
    ],
    [
      'tools/apply.ts',
      "await fs['remove'](path);",
      'remove only in changeset/store.ts',
    ],
    [
      'changeset/save.ts',
      'const { remove: gone } = fs;',
      'remove only in changeset/store.ts',
    ],
    [
      'changeset/envelope.ts',
      "const bytes = Buffer.from('x');",
      'Buffer is not allowed here',
    ],
    [
      'changeset/store.ts',
      "const fs = process.getBuiltinModule('node:fs');",
      'process is not allowed here',
    ],
    [
      'changeset/store.ts',
      "const fs = process.getBuiltinModule('node:fs');",
      'getBuiltinModule is not allowed here',
    ],
    [
      'changeset/run.ts',
      "await fetch('https://example.com');",
      'fetch is not allowed here',
    ],
    [
      'server.ts',
      "const fs = require('node:fs');",
      'require is not allowed here',
    ],
    ['server.ts', 'process.stderr.write(x);', 'process is not allowed here'],
  ])('%s: %s is refused', (file, text, problem) => {
    expect(nameProblems(file, text)).toContain(`${file}: ${problem}`);
  });

  test.each([
    ['main.ts', 'process.stderr.write(x);'],
    ['bin.ts', 'process.exitCode = 2;'],
    [
      'changeset/store.ts',
      'await fs.writeText(path, text); await fs.remove(path);',
    ],
    ['changeset/save.ts', 'return writeChanges(fs, before, after);'],
    [
      'tools/apply.ts',
      'await removeChangeset(fs, dir, id); // writes nothing itself',
    ],
  ])('%s: %s is allowed', (file, text) => {
    expect(nameProblems(file, text)).toEqual([]);
  });
});
