import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

/** `packages/mcp/src` on disk. */
const SRC = fileURLToPath(new URL('./', import.meta.url));

/** The entry files: only `bin.ts` may import `main.ts`, nothing imports `bin.ts`. */
const ENTRY_FILES = ['bin.ts', 'main.ts'];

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
  return [...found, ...nonLiteralImports(text).map(() => null)];
}

/** The `import(…)` calls of a source text whose argument is not a literal, read from the parse tree. */
function nonLiteralImports(text: string): ts.CallExpression[] {
  const source = ts.createSourceFile(
    'x.ts',
    text,
    ts.ScriptTarget.Latest,
    false,
  );
  const found: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      !(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]))
    ) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A path, relative to `src`, without its script extension. */
const stem = (path: string) => path.replace(/\.(?:[cm]?[jt]s|tsx|jsx)$/, '');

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
      } else if (/\.test$/.test(stem(target))) {
        problems.push(`${file}: ${specifier} is a test file`);
      } else if (
        ENTRY_FILES.some((entry) => stem(entry) === stem(target)) &&
        !(file === 'bin.ts' && stem(target) === 'main')
      ) {
        problems.push(`${file}: ${specifier} is an entry file`);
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

/**
 * Node's globals and the ways round the import list: only the entry files
 * may reach the process (FR-12, FR-13 1). Computed member access over other
 * names (`o['wri' + 'teText']`) is not seen (plan section 7).
 */
const NODE_GLOBALS = new Set([
  'process',
  'Buffer',
  'require',
  'getBuiltinModule',
  'fetch',
  'eval',
  'Function',
  'globalThis',
  'Reflect',
  'global',
  'self',
]);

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

/** Whether `node` names a property (a key, a member after a dot), not a value. */
function isPropertyName(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isEnumMember(parent)
  ) {
    return parent.name === node;
  }
  return false;
}

/** The identifiers of a source text that stand for values (not property names, not texts). */
function valueNamesOf(file: string, text: string): Set<string> {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && !isPropertyName(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** The name of a member access (`a.b`, `a['b']`), when it is written out. */
function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

/**
 * Whether a source text reads a member named `constructor` (`a.constructor`,
 * `a['constructor']`, `{ constructor: x } = a`): one read already gives
 * `Function` of a function. A class's own `constructor()` is no read.
 */
function reachesConstructor(file: string, text: string): boolean {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (memberName(node) === 'constructor') found = true;
    if (
      ts.isBindingElement(node) &&
      node.propertyName !== undefined &&
      (ts.isIdentifier(node.propertyName) ||
        ts.isStringLiteralLike(node.propertyName)) &&
      node.propertyName.text === 'constructor'
    ) {
      found = true;
    }
    if (
      ts.isBindingElement(node) &&
      node.propertyName === undefined &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'constructor' &&
      ts.isObjectBindingPattern(node.parent)
    ) {
      found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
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
    const values = valueNamesOf(file, text);
    for (const name of NODE_GLOBALS) {
      if (values.has(name))
        problems.push(`${file}: ${name} is not allowed here`);
    }
    if (reachesConstructor(file, text)) {
      problems.push(`${file}: a constructor member is not to be read`);
    }
  }
  return problems;
}

/** Names no product file may hold, as a module or an identifier or a text (FR-13 2). */
const NEEDLES = [
  'slugify',
  'serializeModel',
  'writeModel',
  'importDdl',
  'yaml',
  'node:child_process',
];

/** The needles a product file holds, read with escapes resolved (identifiers, texts, modules). */
function needleProblems(file: string, text: string): string[] {
  const names = namesOf(file, text);
  const modules = new Set(specifiers(text));
  return NEEDLES.filter(
    (needle) => names.has(needle) || modules.has(needle),
  ).map((needle) => `${file}: ${needle} is in no product file`);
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

  test('what must be there is there: the entry files, their imports, one writeChanges(, the writes in store.ts', () => {
    expect(productFiles()).toEqual(
      expect.arrayContaining(['bin.ts', 'main.ts']),
    );
    const main = new Set(specifiers(read('main.ts')));
    expect(main.has('@erdmaker/core/node')).toBe(true);
    expect(main.has('@modelcontextprotocol/server/stdio')).toBe(true);
    expect(specifiers(read('bin.ts'))).toEqual(['./main.js']);
    expect(read('bin.ts').startsWith('#!/usr/bin/env node\n')).toBe(true);
    const calls = productFiles().flatMap(
      (file) => read(file).split('writeChanges(').length - 1,
    );
    expect(calls.reduce((a, b) => a + b, 0)).toBe(1);
    expect(read('changeset/store.ts')).toContain('.writeText(');
    expect(read('changeset/store.ts')).toContain('.remove(');
  });

  test('no needle in any product file, escapes resolved', () => {
    expect(
      productFiles().flatMap((file) => needleProblems(file, read(file))),
    ).toEqual([]);
  });
});

describe('가져오기 판정기 자체의 시험', () => {
  test.each([
    [
      'server.ts',
      "import { x } from './x.test.js';",
      './x.test.js is a test file',
    ],
    [
      'tools/read.ts',
      "export * from '../model.test.js';",
      '../model.test.js is a test file',
    ],
    [
      'server.ts',
      "export { main } from './main.js';",
      './main.js is an entry file',
    ],
    ['tools/read.ts', "import '../bin.js';", '../bin.js is an entry file'],
    ['main.ts', "import './bin.js';", './bin.js is an entry file'],
  ])('%s: %s is refused (2단계 리뷰)', (file, text, problem) => {
    expect(importProblems(file, text)).toEqual([`${file}: ${problem}`]);
  });

  test('bin.ts may take main.ts', () => {
    expect(
      importProblems('bin.ts', "import { main } from './main.js';"),
    ).toEqual([]);
  });

  test('prose and comments that hold "import (" are no import()', () => {
    expect(
      specifiers(
        [
          "const s = 'erdmaker import (CLI)';",
          '// see import (x)',
          'const t = `import (y)`;',
          'const u = await import(`./literal.js`);',
        ].join('\n'),
      ),
    ).toEqual(['./literal.js']);
  });

  test.each(['eval', 'Function', 'globalThis', 'Reflect', 'global', 'self'])(
    '%s is refused outside the entry files and allowed in them',
    (name) => {
      const text = `const x = ${name};`;
      expect(nameProblems('errors.ts', text)).toContain(
        `errors.ts: ${name} is not allowed here`,
      );
      expect(nameProblems('changeset/store.ts', text)).toContain(
        `changeset/store.ts: ${name} is not allowed here`,
      );
      expect(nameProblems('main.ts', text)).toEqual([]);
    },
  );

  test.each([
    ['const F = (() => 0).constructor.constructor;'],
    ["const F = x['constructor']['constructor'];"],
    ["const f = [].constructor('return 1');"],
    ["const f = o['constructor']('return 1');"],
    ['const F = (() => 0).constructor;'],
    ["const F = x['constructor'];"],
    ['const { constructor: F } = () => 0;'],
  ])(
    'reaching Function through constructor is refused: %s (3단계 리뷰)',
    (text) => {
      expect(nameProblems('errors.ts', text)).toEqual([
        'errors.ts: a constructor member is not to be read',
      ]);
    },
  );

  test.each([
    ['const o = { fetch: 1, process: 2, self: 3 };'],
    ["const t = 'process and fetch and self';"],
    ['const n = row.process + row.global;'],
    [
      'class A { constructor() { this.self = 1; } self = 2; process(): void {} }',
    ],
    ['interface I { fetch: number; Reflect(): void }'],
  ])(
    'property names and texts are not the globals: %s (3단계 리뷰)',
    (text) => {
      expect(nameProblems('errors.ts', text)).toEqual([]);
    },
  );

  test.each([
    ['const p = process.env;', 'process'],
    ['const { argv } = process;', 'process'],
    ['const o = { process };', 'process'],
    ['const g = global;', 'global'],
    ['f(self);', 'self'],
  ])('a global in value position is refused: %s (3단계 리뷰)', (text, name) => {
    expect(nameProblems('errors.ts', text)).toEqual([
      `errors.ts: ${name} is not allowed here`,
    ]);
  });

  test.each([
    ['const f = sl\\u0075gify;', 'slugify'],
    [
      "import { serializ\\u0065Model } from '@erdmaker/core';",
      'serializeModel',
    ],
    [
      "const m = await import('node:child\\u005fprocess');",
      'node:child_process',
    ],
    ["import * as y from 'y\\u0061ml';", 'yaml'],
    ["const w = core['writeModel'];", 'writeModel'],
    ['const i = importDdl;', 'importDdl'],
  ])('a needle written with escapes is caught: %s', (text, needle) => {
    expect(needleProblems('errors.ts', text)).toContain(
      `errors.ts: ${needle} is in no product file`,
    );
  });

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
      "const fs = getBuiltinModule('node:fs');",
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
