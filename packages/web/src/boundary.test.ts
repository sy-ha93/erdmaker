import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

/** `packages/web/src` on disk. */
const SRC = fileURLToPath(new URL('./', import.meta.url));

/** The file API's names, allowed only in `src/fs/` (FR-19). */
const FILE_API_NAMES = [
  'showDirectoryPicker',
  'getAsFileSystemHandle',
  'getFileHandle',
  'getDirectoryHandle',
  'createWritable',
  'removeEntry',
  'FileSystemObserver',
  'navigator.storage',
  'queryPermission',
  'requestPermission',
  'indexedDB',
];

/** The folder of the file layer, relative to `src`. */
const FILE_LAYER = 'fs/';

/** The one file that implements `FileSystemAdapter` (AC-12). */
const ADAPTER_FILE = 'fs/handle-fs.ts';

/** The one file that may name the `.git` folder: the watcher leaves it out (FR-07). */
const GIT_FOLDER_NAME_IN = 'fs/watch.ts';

/** A path, relative to `src`, without its script extension. */
const stem = (path: string) =>
  path.replace(/\.(?:d\.)?(?:[cm]?[jt]s|tsx|jsx)$/, '');

/** Files only tests use: tests, test helpers, the test setup. */
function isTestOnly(path: string): boolean {
  return (
    /\.test$/.test(stem(path)) ||
    path.startsWith('testing/') ||
    path.startsWith('fs/testing/') ||
    stem(path) === 'test-setup'
  );
}

/** A script under `src` that the app is built from. */
function isProductFile(path: string): boolean {
  return /\.(?:[cm]?[jt]s|tsx|jsx)$/.test(path) && !isTestOnly(path);
}

/** Product files as paths relative to `src`, in code unit order. */
function productFiles(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[])
    .map((path) => path.split('\\').join('/'))
    .filter(isProductFile)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

const read = (file: string) => readFileSync(`${SRC}${file}`, 'utf8');

/** FR-19's names in a file outside `src/fs/`, read as plain text: code, comments and texts alike. */
function fileApiProblems(file: string, text: string): string[] {
  if (file.startsWith(FILE_LAYER) || isTestOnly(file)) return [];
  return FILE_API_NAMES.filter((name) => text.includes(name)).map(
    (name) => `${file}: ${name} is for src/fs only`,
  );
}

/**
 * Every module a source text names, as TypeScript reads them (imports,
 * re-exports, `import()` and `require()` of a literal, triple-slash
 * references), then `null` for each `import(` of anything but a literal.
 */
function specifiers(file: string, text: string): (string | null)[] {
  const info = ts.preProcessFile(text, true, true);
  const found: (string | null)[] = [
    ...info.importedFiles,
    ...info.referencedFiles,
    ...info.typeReferenceDirectives,
  ].map((entry) => entry.fileName);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      !(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]))
    ) {
      found.push(null);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const isNodeBuiltin = (specifier: string) =>
  specifier.startsWith('node:') ||
  builtinModules.includes(specifier.split('/')[0]);

/** A package whose name holds the word `git` (`isomorphic-git`, `simple-git`). */
const isGitPackage = (specifier: string) =>
  /(?:^|[-/@])git(?:$|[-/])/.test(specifier);

/** What is wrong with the imports of the product file `file` (FR-19). */
function importProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  for (const specifier of specifiers(file, text)) {
    if (specifier === null) {
      problems.push(`${file}: import() of something other than a literal`);
    } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const target = posix.normalize(
        posix.join(posix.dirname(file), specifier),
      );
      if (target.startsWith('../')) {
        problems.push(`${file}: ${specifier} is outside src`);
      } else if (isTestOnly(target)) {
        problems.push(`${file}: ${specifier} is for tests only`);
      }
    } else if (specifier.startsWith('@erdmaker/')) {
      if (specifier !== '@erdmaker/core') {
        problems.push(`${file}: ${specifier}; only @erdmaker/core`);
      }
    } else if (isNodeBuiltin(specifier)) {
      problems.push(`${file}: ${specifier} is a Node module`);
    } else if (isGitPackage(specifier)) {
      problems.push(`${file}: ${specifier}; no Git in the app`);
    }
  }
  return problems;
}

/** The texts of a source's string literals and template pieces. */
function textsOf(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const texts: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      texts.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return texts;
}

/**
 * Code that runs Git or reads `.git` (FR-19): a text naming the program
 * `git` or a path into `.git`. The name `.git` alone is allowed in the
 * watcher, which leaves that folder out.
 */
function gitProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  for (const piece of textsOf(file, text)) {
    if (piece === 'git') {
      problems.push(`${file}: the text 'git'`);
    } else if (/(?:^|\/)\.git(?:\/|$)/.test(piece)) {
      if (!(file === GIT_FOLDER_NAME_IN && piece === '.git')) {
        problems.push(`${file}: the path ${JSON.stringify(piece)}`);
      }
    }
  }
  return problems;
}

const ADAPTER_MEMBERS = ['readText', 'writeText', 'list', 'remove'];

/** The name of an object literal's or class's member, when it is written plainly. */
function memberName(member: ts.Node): string | undefined {
  if (ts.isShorthandPropertyAssignment(member)) return member.name.text;
  if (
    ts.isPropertyAssignment(member) ||
    ts.isMethodDeclaration(member) ||
    ts.isPropertyDeclaration(member) ||
    ts.isGetAccessorDeclaration(member)
  ) {
    const name = member.name;
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) return name.text;
    if (
      ts.isComputedPropertyName(name) &&
      ts.isStringLiteralLike(name.expression)
    ) {
      return name.expression.text;
    }
  }
  return undefined;
}

/** How many object literals and classes in a source define all four adapter members. */
function adapterObjects(file: string, text: string): number {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let count = 0;
  const visit = (node: ts.Node): void => {
    const members = ts.isObjectLiteralExpression(node)
      ? node.properties
      : ts.isClassLike(node)
        ? node.members
        : undefined;
    if (members) {
      const names = new Set(members.map(memberName));
      if (ADAPTER_MEMBERS.every((name) => names.has(name))) count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

/** Another `FileSystemAdapter` in the app (AC-12): only `createHandleFileSystem` is one. */
function adapterProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  if (file !== ADAPTER_FILE && adapterObjects(file, text) > 0) {
    problems.push(`${file}: another file system adapter`);
  }
  for (const name of ['createMemoryFileSystem', 'createNodeFileSystem']) {
    if (text.includes(name)) problems.push(`${file}: ${name}`);
  }
  return problems;
}

/** Every check on one product file. */
const problemsOf = (file: string, text: string) => [
  ...fileApiProblems(file, text),
  ...importProblems(file, text),
  ...gitProblems(file, text),
  ...adapterProblems(file, text),
];

describe('AC-26·AC-12 경계', () => {
  test('finds the product files and leaves out tests and their helpers', () => {
    const files = productFiles();
    expect(files).toEqual(
      expect.arrayContaining([
        'fs/dom.d.ts',
        'fs/handle-fs.ts',
        'fs/idb.ts',
        'fs/path.ts',
        'fs/probe.ts',
        'main.tsx',
        'state/kv.ts',
        'ui/App.tsx',
      ]),
    );
    expect(files.filter(isTestOnly)).toEqual([]);
    expect(files).not.toContain('fs/testing/fake-handle.ts');
    expect(files).not.toContain('test-setup.ts');
    expect(files).not.toContain('boundary.test.ts');
  });

  test('AC-26: no file API name outside src/fs (FR-19)', () => {
    expect(
      productFiles().flatMap((file) => fileApiProblems(file, read(file))),
    ).toEqual([]);
  });

  test('every import is allowed: the core only as @erdmaker/core, no Node module, no test helper', () => {
    expect(
      productFiles().flatMap((file) => importProblems(file, read(file))),
    ).toEqual([]);
  });

  test('no code runs Git or reads .git, and no Git package is a dependency', () => {
    expect(
      productFiles().flatMap((file) => gitProblems(file, read(file))),
    ).toEqual([]);
    const pkg = JSON.parse(read('../package.json')) as Record<
      string,
      Record<string, string> | undefined
    >;
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(names.filter(isGitPackage)).toEqual([]);
  });

  test('AC-12: createHandleFileSystem is the only file system adapter in src', () => {
    expect(
      productFiles().flatMap((file) => adapterProblems(file, read(file))),
    ).toEqual([]);
    expect(adapterObjects(ADAPTER_FILE, read(ADAPTER_FILE))).toBe(1);
    expect(read(ADAPTER_FILE)).toContain(
      'export function createHandleFileSystem(',
    );
  });

  describe('검사 함수', () => {
    test('AC-26: showDirectoryPicker in src/ui/x.tsx is caught', () => {
      expect(
        problemsOf(
          'ui/x.tsx',
          'export const pick = () => window.showDirectoryPicker();',
        ),
      ).toEqual(['ui/x.tsx: showDirectoryPicker is for src/fs only']);
    });

    test("AC-26: import { requestPermission } from '../fs/open' in src/state/x.ts is caught", () => {
      expect(
        problemsOf(
          'state/x.ts',
          "import { requestPermission } from '../fs/open';",
        ),
      ).toEqual(['state/x.ts: requestPermission is for src/fs only']);
    });

    test("AC-26: import { requestReadAccess } from '../fs/open' passes", () => {
      expect(
        problemsOf(
          'state/x.ts',
          [
            "import { requestReadAccess } from '../fs/open';",
            'export const reopen = (handle: FileSystemDirectoryHandle) =>',
            '  requestReadAccess(handle);',
          ].join('\n'),
        ),
      ).toEqual([]);
    });

    test.each(FILE_API_NAMES)(
      'AC-26: %s is caught in code, a comment and a text outside src/fs, and passes inside it',
      (name) => {
        for (const text of [
          `const x = globalThis.${name};`,
          `// calls ${name} somewhere`,
          `const label = '${name}';`,
        ]) {
          expect(fileApiProblems('debug.ts', text)).toEqual([
            `debug.ts: ${name} is for src/fs only`,
          ]);
        }
        expect(
          fileApiProblems('fs/open.ts', `const x = globalThis.${name};`),
        ).toEqual([]);
      },
    );

    test.each([
      ['ui/x.test.tsx'],
      ['state/x.test.ts'],
      ['testing/clock.ts'],
      ['fs/testing/fake-handle.ts'],
      ['test-setup.ts'],
    ])('AC-26: the test-only file %s is not held to FR-19', (file) => {
      expect(fileApiProblems(file, 'h.requestPermission();')).toEqual([]);
      expect(isProductFile(file)).toBe(false);
    });

    test.each([
      [
        "import { createNodeFileSystem } from '@erdmaker/core/node';",
        '@erdmaker/core/node; only @erdmaker/core',
      ],
      [
        "import { normalizePath } from '../../../core/src/fs/path';",
        '../../../core/src/fs/path is outside src',
      ],
      [
        "import { readFile } from 'node:fs/promises';",
        'node:fs/promises is a Node module',
      ],
      ["import { join } from 'path';", 'path is a Node module'],
      [
        "import { createClock } from '../testing/clock';",
        '../testing/clock is for tests only',
      ],
      [
        "import { createFakeFolder } from '../fs/testing/fake-handle';",
        '../fs/testing/fake-handle is for tests only',
      ],
      ["import '../test-setup';", '../test-setup is for tests only'],
      ["import { x } from './x.test';", './x.test is for tests only'],
      [
        "import git from 'isomorphic-git';",
        'isomorphic-git; no Git in the app',
      ],
      [
        'const m = await import(name);',
        'import() of something other than a literal',
      ],
    ])('AC-26: the import %s is refused', (text, problem) => {
      expect(importProblems('state/x.ts', text)).toEqual([
        `state/x.ts: ${problem}`,
      ]);
    });

    test.each([
      ["import { loadModel } from '@erdmaker/core';"],
      ["import { useStore } from 'zustand';"],
      ["import { ReactFlow } from '@xyflow/react';"],
      ["import { createHandleFileSystem } from '../fs/handle-fs';"],
      ["import type { KeyValueStore } from './kv';"],
    ])('AC-26: the import %s is allowed', (text) => {
      expect(importProblems('state/x.ts', text)).toEqual([]);
    });

    test.each([
      ["const head = await fs.readText('.git/HEAD');", '".git/HEAD"'],
      ["const dir = 'project/.git';", '"project/.git"'],
      ["const skip = new Set(['.git']);", '".git"'],
      ["run('git', ['status']);", null],
    ])('AC-26: Git in %s is caught', (text, path) => {
      expect(gitProblems('state/x.ts', text)).toEqual([
        path === null
          ? "state/x.ts: the text 'git'"
          : `state/x.ts: the path ${path}`,
      ]);
    });

    test('AC-26: the watcher may name the .git folder to leave it out; .gitignore is no Git', () => {
      expect(
        gitProblems(
          'fs/watch.ts',
          "const skip = new Set(['.git', 'node_modules']);",
        ),
      ).toEqual([]);
      expect(gitProblems('fs/watch.ts', "fs.readText('.git/HEAD');")).toEqual([
        'fs/watch.ts: the path ".git/HEAD"',
      ]);
      expect(gitProblems('state/x.ts', "const ignore = '.gitignore';")).toEqual(
        [],
      );
    });

    test.each([
      [
        'methods',
        'const fs = { async readText() {}, async writeText() {}, async list() {}, async remove() {} };',
      ],
      [
        'properties',
        'export const fs = { readText: r, writeText: w, list: l, remove: x };',
      ],
      ['shorthand', 'const fs = { readText, writeText, list, remove };'],
      [
        'quoted keys',
        "const fs = { 'readText': r, ['writeText']: w, list: l, remove: x };",
      ],
      [
        'a class',
        'class MemoryFs { readText() {} writeText() {} list() {} remove() {} }',
      ],
    ])('AC-12: another adapter written with %s is caught', (_, text) => {
      expect(adapterProblems('state/x.ts', text)).toEqual([
        'state/x.ts: another file system adapter',
      ]);
    });

    test('AC-12: three of the four members are no adapter; the core’s other adapters are caught by name', () => {
      expect(
        adapterProblems('state/x.ts', 'const o = { readText, list, remove };'),
      ).toEqual([]);
      expect(
        adapterProblems(
          'state/x.ts',
          "import { createMemoryFileSystem } from '@erdmaker/core';",
        ),
      ).toEqual(['state/x.ts: createMemoryFileSystem']);
    });
  });
});
