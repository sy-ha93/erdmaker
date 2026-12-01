import { createMemoryFileSystem, type FileSystemAdapter } from '@erdmaker/core';
import { exampleFiles, type Files } from '../../core/src/testing/example.js';

export type { Files };

/**
 * The example model's files, each path under `prefix` (`'shop/'` puts the
 * model one folder below the opened folder; `''` makes it the opened folder).
 */
export function exampleCopy(prefix = ''): Files {
  const files: Files = {};
  for (const [path, text] of Object.entries(exampleFiles())) {
    files[`${prefix}${path}`] = text;
  }
  return files;
}

/**
 * A memory adapter over `files`, made by the built `@erdmaker/core`: the
 * server's `loadModel` and `writeChanges` only know that build's
 * `FileNotFoundError` (plan 2.5).
 */
export function memoryFs(files: Readonly<Files> = {}): FileSystemAdapter {
  return createMemoryFileSystem(files);
}

/** A copy of `files` with `path` set to `text`. */
export function withFile(
  files: Readonly<Files>,
  path: string,
  text: string,
): Files {
  return { ...files, [path]: text };
}

/** A copy of `files` without `path`; throws when there is no such file. */
export function withoutFile(files: Readonly<Files>, path: string): Files {
  if (!Object.hasOwn(files, path)) throw new Error(`No file ${path}`);
  const copy = { ...files };
  delete copy[path];
  return copy;
}

/** Every file of a memory adapter, read through its `list` and `readText`. */
export async function readAll(fs: FileSystemAdapter, dir = ''): Promise<Files> {
  const files: Files = {};
  const pending = [dir];
  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    for (const entry of await fs.list(at)) {
      const path = at === '' ? entry.name : `${at}/${entry.name}`;
      if (entry.kind === 'directory') pending.push(path);
      else files[path] = await fs.readText(path);
    }
  }
  return Object.fromEntries(
    Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/**
 * The changeset file of appendix D.6, copied from the spec as it is (1,484
 * bytes in UTF-8, the client being `claude-code` `2.1.333`).
 */
export const D6_TEXT = [
  '{',
  '  "version": 1,',
  '  "model": "shop",',
  '  "title": "배송 엔터티 추가",',
  '  "createdAt": "2026-12-01T09:30:12Z",',
  '  "updatedAt": "2026-12-01T09:30:12Z",',
  '  "author": {',
  '    "tool": "erdmaker-mcp",',
  '    "toolVersion": "0.0.0",',
  '    "client": "claude-code",',
  '    "clientVersion": "2.1.333"',
  '  },',
  '  "commands": [',
  '    {',
  '      "type": "entity.create",',
  '      "name": "배송",',
  '      "physical": {',
  '        "name": "DELIVERY"',
  '      },',
  '      "id": "delivery"',
  '    },',
  '    {',
  '      "type": "attribute.create",',
  '      "entity": "delivery",',
  '      "name": "배송번호",',
  '      "domain": "number",',
  '      "nullable": false,',
  '      "physical": {',
  '        "name": "DLVR_NO"',
  '      },',
  '      "id": "dlvr_no"',
  '    },',
  '    {',
  '      "type": "attribute.create",',
  '      "entity": "delivery",',
  '      "name": "배송일시",',
  '      "domain": "datetime",',
  '      "physical": {',
  '        "name": "DLVR_DTM"',
  '      },',
  '      "id": "dlvr_dtm"',
  '    },',
  '    {',
  '      "type": "key.create",',
  '      "entity": "delivery",',
  '      "kind": "primary",',
  '      "attributes": [',
  '        "dlvr_no"',
  '      ],',
  '      "id": "pk"',
  '    },',
  '    {',
  '      "type": "relationship.create",',
  '      "kind": "non-identifying",',
  '      "parent": "order",',
  '      "child": "delivery",',
  '      "verbPhrase": {',
  '        "parentToChild": "배송된다"',
  '      },',
  '      "id": "order_delivery"',
  '    }',
  '  ],',
  '  "generated": [',
  '    {',
  '      "entity": "delivery",',
  '      "attribute": "ord_no",',
  '      "relationship": "order_delivery",',
  '      "parentAttribute": "ord_no"',
  '    }',
  '  ],',
  '  "generatedKeys": []',
  '}',
  '',
].join('\n');
