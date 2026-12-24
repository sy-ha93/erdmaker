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

/** The one file that reads a repository, and gives a version of it as an adapter that only reads (F14). */
const GIT_READER = 'fs/git.ts';

/**
 * The adapters that wrap the folder's adapter to record what passes (F10
 * FR-06·07): they hold no file API and pass every call on.
 */
const WRAPPER_FILES = ['state/disk-record.ts', 'state/save.ts'];

/** The one file whose adapter is a copy in memory: the chat's tools work there. */
const MEMORY_COPY_IN = 'chat/workspace.ts';

/** Packages for one place only: the MCP tools and the Claude SDK are the chat's, ELK the arranger's. */
const ONLY_UNDER: Readonly<Record<string, string>> = {
  '@erdmaker/mcp/toolbox': '',
  '@erdmaker/mcp/changeset': '',
  'isomorphic-git': GIT_READER,
  'buffer/': 'fs/buffer.ts',
  '@anthropic-ai/sdk': 'chat/claude.ts',
  'elkjs/lib/elk-api.js': 'layout/',
  'elkjs/lib/elk-worker.min.js?url': 'layout/',
};

/** The file, beside the reader, that may name the `.git` folder: the watcher leaves it out (FR-07). */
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

/**
 * The text as the names are looked for in it: no white space, `?.` as `.`,
 * and a quoted member (`['x']`, `?.["x"]`) as `.x`. So `navigator?.storage`,
 * `navigator\n  .storage` and `navigator['storage']` all read `navigator.storage`.
 */
const flatten = (text: string) =>
  text
    .replace(/\s+/g, '')
    .replace(/\??\.?\[(['"`])([\w$]+)\1\]/g, '.$2')
    .replace(/\?\./g, '.');

/** `{ storage } = navigator`, `{ a, storage: s } = window.navigator` (flattened). */
const STORAGE_TAKEN_APART =
  /\{(?:[^{}]*,)?storage(?::[\w$]+)?(?:=[^,{}]*)?(?:,[^{}]*)?\}=(?:[\w$]+\.)*navigator\b/;

/**
 * FR-19's names in a file outside `src/fs/`, read as text, code, comments
 * and texts alike, both as written and flattened; `navigator.storage` also
 * when it is taken apart.
 */
function fileApiProblems(file: string, text: string): string[] {
  if (file.startsWith(FILE_LAYER) || isTestOnly(file)) return [];
  const flat = flatten(text);
  return FILE_API_NAMES.filter(
    (name) =>
      text.includes(name) ||
      flat.includes(name) ||
      (name === 'navigator.storage' && STORAGE_TAKEN_APART.test(flat)),
  ).map((name) => `${file}: ${name} is for src/fs only`);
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
  const isImportMetaUrl = (node: ts.Node | undefined) =>
    node !== undefined &&
    ts.isPropertyAccessExpression(node) &&
    ts.isMetaProperty(node.expression) &&
    node.name.text === 'url';
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      !(node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]))
    ) {
      found.push(null);
    }
    // import.meta.glob('<pattern>' | ['<pattern>', …]): each pattern, without a leading `!`.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isMetaProperty(node.expression.expression) &&
      node.expression.name.text === 'glob'
    ) {
      const first = node.arguments[0];
      const patterns =
        first && ts.isArrayLiteralExpression(first) ? first.elements : [first];
      for (const pattern of patterns) {
        found.push(
          pattern && ts.isStringLiteralLike(pattern)
            ? pattern.text.replace(/^!/, '')
            : null,
        );
      }
    }
    // new URL('<path>', import.meta.url) names a file as an import does.
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'URL' &&
      isImportMetaUrl(node.arguments?.[1])
    ) {
      const first = node.arguments?.[0];
      found.push(first && ts.isStringLiteralLike(first) ? first.text : null);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const isNodeBuiltin = (specifier: string) =>
  specifier.startsWith('node:') ||
  builtinModules.includes(specifier.split('/')[0]);

/** Git packages whose names do not hold `git` as a word of their own. */
const GIT_PACKAGE_NAMES = new Set(['nodegit', 'dugite']);

/**
 * A Git package: a segment of its name (between `/`, without the scope's
 * `@`) that is `git`, holds `git` as a word between `-`, `.` or `_`
 * (`isomorphic-git`, `simple-git`, `@napi-rs/simple-git`), or is a known
 * one (`nodegit`, `dugite`). Names that merely hold the letters (`digit`,
 * `github-slugger`) are not.
 */
const isGitPackage = (specifier: string) =>
  specifier.split('/').some((segment) => {
    const name = segment.replace(/^@/, '').toLowerCase();
    return GIT_PACKAGE_NAMES.has(name) || name.split(/[-._]/).includes('git');
  });

/** What is wrong with the imports of the product file `file` (FR-19). */
function importProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  for (const specifier of specifiers(file, text)) {
    if (specifier === null) {
      problems.push(`${file}: import() of something other than a literal`);
    } else if (specifier !== 'buffer/' && isNodeBuiltin(specifier)) {
      problems.push(`${file}: ${specifier} is a Node module`);
    } else if (specifier.startsWith('/') || specifier.includes(':')) {
      problems.push(`${file}: ${specifier} is an absolute path or a URL`);
    } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const target = posix.normalize(
        posix.join(posix.dirname(file), specifier),
      );
      if (target.startsWith('../')) {
        problems.push(`${file}: ${specifier} is outside src`);
      } else if (isTestOnly(target)) {
        problems.push(`${file}: ${specifier} is for tests only`);
      }
    } else if (specifier in ONLY_UNDER) {
      if (!file.startsWith(ONLY_UNDER[specifier]!)) {
        problems.push(`${file}: ${specifier}; only ${ONLY_UNDER[specifier]}`);
      }
    } else if (specifier.startsWith('@erdmaker/')) {
      if (specifier !== '@erdmaker/core') {
        problems.push(`${file}: ${specifier}; only @erdmaker/core`);
      }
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
    // The program as a command line would name it: `git`, `git status`,
    // `git log --oneline`; not prose such as `Git 저장소`.
    if (/^git(?: [a-z-]+)*$/i.test(piece)) {
      problems.push(`${file}: the text ${JSON.stringify(piece)}`);
    } else if (/(?:^|\/)\.git(?:\/|$)/i.test(piece)) {
      if (
        file !== GIT_READER &&
        !(file === GIT_FOLDER_NAME_IN && piece === '.git')
      ) {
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

const isAdapterType = (type: ts.TypeNode | undefined) =>
  type !== undefined &&
  ts.isTypeReferenceNode(type) &&
  ts.isIdentifier(type.typeName) &&
  type.typeName.text === 'FileSystemAdapter';

const isHandleFileSystemCall = (node: ts.Expression | undefined) =>
  node !== undefined &&
  ts.isCallExpression(node) &&
  ts.isIdentifier(node.expression) &&
  node.expression.text === 'createHandleFileSystem';

/**
 * Code that makes something a `FileSystemAdapter` by type, however its
 * members are put together: `as` or `satisfies FileSystemAdapter`, or a
 * variable of that type not made by `createHandleFileSystem(…)`.
 */
function adapterTypings(file: string, text: string): number {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  let count = 0;
  const visit = (node: ts.Node): void => {
    if (
      (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) &&
      isAdapterType(node.type)
    ) {
      count += 1;
    } else if (
      ts.isVariableDeclaration(node) &&
      isAdapterType(node.type) &&
      !isHandleFileSystemCall(node.initializer)
    ) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

/** Another `FileSystemAdapter` in the app (AC-12): only `createHandleFileSystem` is one. */
function adapterProblems(file: string, text: string): string[] {
  const problems: string[] = [];
  if (
    file !== ADAPTER_FILE &&
    file !== GIT_READER &&
    !WRAPPER_FILES.includes(file) &&
    (adapterObjects(file, text) > 0 || adapterTypings(file, text) > 0)
  ) {
    problems.push(`${file}: another file system adapter`);
  }
  for (const name of ['createMemoryFileSystem', 'createNodeFileSystem']) {
    if (name === 'createMemoryFileSystem' && file === MEMORY_COPY_IN) continue;
    if (text.includes(name)) problems.push(`${file}: ${name}`);
  }
  return problems;
}

/** The one product file that may name each of the core's edit and save entries (F10 FR-19). */
const EDIT_ENTRIES = {
  createEditor: 'state/edit.ts',
  writeChanges: 'state/save.ts',
} as const;

/**
 * `createEditor` or `writeChanges` named outside its one file (F10 FR-19,
 * AC-04): as an identifier (an import, a call, a property) or as a string
 * (a lookup by name). Comments are not code.
 */
function editEntryProblems(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  const named = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) {
      named.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const piece of textsOf(file, text)) named.add(piece);
  return Object.entries(EDIT_ENTRIES)
    .filter(([name, home]) => file !== home && named.has(name))
    .map(([name, home]) => `${file}: ${name} is for ${home} only`);
}

/** Every check on one product file. */
const problemsOf = (file: string, text: string) => [
  ...fileApiProblems(file, text),
  ...importProblems(file, text),
  ...gitProblems(file, text),
  ...adapterProblems(file, text),
  ...editEntryProblems(file, text),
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

  test('no code runs Git, only fs/git.ts reads .git, and isomorphic-git is the only Git package', () => {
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
    expect(names.filter(isGitPackage)).toEqual(['isomorphic-git']);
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

  test('AC-04: createEditor is only in state/edit.ts, writeChanges only in state/save.ts (F10 FR-19)', () => {
    expect(
      productFiles().flatMap((file) => editEntryProblems(file, read(file))),
    ).toEqual([]);
    expect(read(EDIT_ENTRIES.createEditor)).toMatch(/\bcreateEditor\(/);
    expect(read(EDIT_ENTRIES.writeChanges)).toMatch(/\bwriteChanges\(/);
  });

  describe('검사 함수', () => {
    test('AC-04: writeChanges written into src/ui is caught, imported, renamed or looked up by name', () => {
      expect(
        problemsOf(
          'ui/x.tsx',
          [
            "import { writeChanges } from '@erdmaker/core';",
            'export const save = (fs, a, b) => writeChanges(fs, a, b);',
          ].join('\n'),
        ),
      ).toEqual(['ui/x.tsx: writeChanges is for state/save.ts only']);
      expect(
        problemsOf(
          'ui/y.tsx',
          "import { writeChanges as keep } from '@erdmaker/core';",
        ),
      ).toEqual(['ui/y.tsx: writeChanges is for state/save.ts only']);
      expect(
        problemsOf(
          'ui/z.tsx',
          [
            "import * as core from '@erdmaker/core';",
            "export const save = core['writeChanges'];",
          ].join('\n'),
        ),
      ).toEqual(['ui/z.tsx: writeChanges is for state/save.ts only']);
    });

    test('AC-04: createEditor outside state/edit.ts is caught; the two files themselves and comments pass', () => {
      expect(
        problemsOf(
          'state/controller.ts',
          "import { createEditor } from '@erdmaker/core';\nexport const e = createEditor;",
        ),
      ).toEqual([
        'state/controller.ts: createEditor is for state/edit.ts only',
      ]);
      expect(
        editEntryProblems(
          'state/edit.ts',
          "import { createEditor } from '@erdmaker/core';",
        ),
      ).toEqual([]);
      expect(
        editEntryProblems(
          'state/save.ts',
          "import { writeChanges } from '@erdmaker/core';",
        ),
      ).toEqual([]);
      expect(
        editEntryProblems(
          'state/disk-record.ts',
          '/** What `writeChanges` reads on its own. */\nexport const x = 1;',
        ),
      ).toEqual([]);
    });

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
      ["import git from 'isomorphic-git';", 'isomorphic-git; only fs/git.ts'],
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
          ? 'state/x.ts: the text "git"'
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

    test('AC-26: the eleven names are the list of FR-19 in the spec', () => {
      const spec = read('../../../docs/specs/web-viewer.md');
      const line = spec
        .split('\n')
        .find((l) => l.startsWith('- `src/fs/` 밖의 원본'));
      expect(line).toBeDefined();
      const listed = [
        ...(line ?? '')
          .split(':')
          .slice(1)
          .join(':')
          .matchAll(/`([^`]+)`/g),
      ].map((m) => m[1]);
      expect(FILE_API_NAMES).toEqual(listed);
      expect(FILE_API_NAMES).toHaveLength(11);
    });

    test.each([
      [
        'optional chaining',
        'const root = await navigator?.storage.getDirectory();',
      ],
      [
        'a line break',
        'const root = await navigator\n  .storage\n  .getDirectory();',
      ],
      ['a quoted member', "const s = navigator['storage'];"],
      ['an optional quoted member', 'const s = navigator?.["storage"];'],
      ['destructuring', 'const { storage } = navigator;'],
      [
        'destructuring with others and a new name',
        'const { language, storage: s } = window.navigator;',
      ],
      [
        'destructuring over lines',
        'const {\n  storage,\n  ...rest\n} = globalThis.navigator;',
      ],
      [
        'a quoted name of another API',
        "const pick = window['showDirectoryPicker'];",
      ],
    ])(
      'AC-26: navigator.storage and the like written with %s are caught',
      (_, text) => {
        expect(fileApiProblems('state/x.ts', text)).not.toEqual([]);
      },
    );

    test.each([
      ['const { language } = navigator;'],
      ["const storageKey = 'erdmaker'; const lang = navigator.language;"],
      ['const { storage } = settings;'],
    ])('AC-26: %s is no file API', (text) => {
      expect(fileApiProblems('state/x.ts', text)).toEqual([]);
    });

    test.each([
      [
        "import { normalizePath } from '/repo/packages/core/src/fs/path';",
        '/repo/packages/core/src/fs/path is an absolute path or a URL',
      ],
      [
        "import x from '/@fs/repo/packages/core/src/index.ts';",
        '/@fs/repo/packages/core/src/index.ts is an absolute path or a URL',
      ],
      [
        "import x from 'virtual:core';",
        'virtual:core is an absolute path or a URL',
      ],
      [
        "import x from 'https://cdn.example.com/x.js';",
        'https://cdn.example.com/x.js is an absolute path or a URL',
      ],
      [
        "const files = import.meta.glob('../../../core/src/**');",
        '../../../core/src/** is outside src',
      ],
      [
        "const files = import.meta.glob(['./view/*.ts', '!../../core/src/x.ts']);",
        '../../core/src/x.ts is outside src',
      ],
      [
        "const url = new URL('../../../core/src/fs/path.ts', import.meta.url);",
        '../../../core/src/fs/path.ts is outside src',
      ],
      [
        "const url = new URL('../testing/clock.ts', import.meta.url);",
        '../testing/clock.ts is for tests only',
      ],
      ["import git from 'nodegit';", 'nodegit; no Git in the app'],
      ["import git from 'git';", 'git; no Git in the app'],
      [
        "import git from 'isomorphic-git/http/web';",
        'isomorphic-git/http/web; no Git in the app',
      ],
      ["import { Git } from '@git/core';", '@git/core; no Git in the app'],
      ["import { exec } from 'dugite';", 'dugite; no Git in the app'],
      [
        "import { simpleGit } from 'simple-git';",
        'simple-git; no Git in the app',
      ],
      [
        "import { Repo } from '@napi-rs/simple-git';",
        '@napi-rs/simple-git; no Git in the app',
      ],
    ])('AC-26: the reference %s is refused', (text, problem) => {
      expect(importProblems('state/x.ts', text)).toEqual([
        `state/x.ts: ${problem}`,
      ]);
    });

    test.each([
      ["const files = import.meta.glob('./view/*.ts');"],
      ["const url = new URL('./worker.ts', import.meta.url);"],
      ["const url = new URL('https://example.com/');"],
      ["import slug from 'github-slugger';"],
      ["import { digits } from 'x-digit';"],
      ["import legit from 'legit';"],
      ["import x from '@scope/gitter';"],
    ])('AC-26: the reference %s is allowed', (text) => {
      expect(importProblems('state/x.ts', text)).toEqual([]);
    });

    test.each([
      ["spawn('git status');", 'the text "git status"'],
      ["run('GIT', ['log']);", 'the text "GIT"'],
      ["run('git log --oneline');", 'the text "git log --oneline"'],
      [
        "exec('git rev-parse --abbrev-ref');",
        'the text "git rev-parse --abbrev-ref"',
      ],
      ["const head = await fs.readText('.GIT/HEAD');", 'the path ".GIT/HEAD"'],
      ["const dir = 'models/.Git';", 'the path "models/.Git"'],
    ])('AC-26: Git in %s is caught in any case', (text, problem) => {
      expect(gitProblems('state/x.ts', text)).toEqual([
        `state/x.ts: ${problem}`,
      ]);
    });

    test('AC-26: words that only hold git are no Git', () => {
      expect(
        gitProblems(
          'state/x.ts',
          "const a = ['digit', 'x-digit', 'github', '.github/x', 'gitter-like', 'Git 저장소', 'git은 읽지 않는다', 'git\\tstatus'];",
        ),
      ).toEqual([]);
    });

    test.each([
      ['as', 'const fs = { ...reads } as FileSystemAdapter;'],
      [
        'satisfies',
        'export const fs = { ...reads, writeText, remove } satisfies FileSystemAdapter;',
      ],
      ['a typed variable', 'const fs: FileSystemAdapter = makeMine(root);'],
      [
        'a typed variable filled later',
        'let fs: FileSystemAdapter;\nfs.readText = r;',
      ],
    ])('AC-12: an adapter made by type with %s is caught', (_, text) => {
      expect(adapterProblems('state/x.ts', text)).toEqual([
        'state/x.ts: another file system adapter',
      ]);
    });

    test('AC-12: a variable made by createHandleFileSystem and a parameter of the type pass', () => {
      expect(
        adapterProblems(
          'state/x.ts',
          [
            'const fs: FileSystemAdapter = createHandleFileSystem(root);',
            'export function read(fs: FileSystemAdapter) { return fs.list(""); }',
          ].join('\n'),
        ),
      ).toEqual([]);
    });
  });
});
