import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { exampleJson } from '../build/example.ts';
import { EXAMPLE_DIR, exampleFiles } from '../../core/src/testing/example.ts';

const byCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

let temporary: string | undefined;
afterEach(() => {
  if (temporary !== undefined)
    rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});

describe('예제 번들', () => {
  test('holds the 29 example files keyed by relative path in code unit order', () => {
    const keys = Object.keys(exampleJson(EXAMPLE_DIR));
    expect(keys).toHaveLength(29);
    expect(keys).toEqual([...keys].sort(byCodeUnits));
    expect(keys).toContain('model.yaml');
    expect(keys).toContain('entities/order.yaml');
    expect(keys).toContain('layouts/sales.json');
  });

  test("texts are the core's exampleFiles() and the files' bytes", () => {
    const bundle = exampleJson(EXAMPLE_DIR);
    const files = exampleFiles();
    expect(Object.keys(bundle)).toEqual(Object.keys(files));
    for (const [path, text] of Object.entries(bundle)) {
      expect(text).toBe(files[path]);
      expect(Buffer.from(text, 'utf8')).toEqual(
        readFileSync(join(EXAMPLE_DIR, path)),
      );
    }
  });

  test('keeps a BOM, sorts nested folders by code units, and survives JSON', () => {
    temporary = mkdtempSync(join(tmpdir(), 'erdmaker-web-example-'));
    mkdirSync(join(temporary, 'b'));
    mkdirSync(join(temporary, 'B'));
    writeFileSync(join(temporary, 'b', 'x.yaml'), '﻿id: x\r\n');
    writeFileSync(join(temporary, 'B', 'y.yaml'), 'y');
    writeFileSync(join(temporary, 'a.yaml'), 'a');
    writeFileSync(join(temporary, '가.yaml'), '가');
    const bundle = exampleJson(temporary);
    expect(bundle).toEqual({
      'B/y.yaml': 'y',
      'a.yaml': 'a',
      'b/x.yaml': '﻿id: x\r\n',
      '가.yaml': '가',
    });
    expect(Object.keys(bundle)).toEqual([
      'B/y.yaml',
      'a.yaml',
      'b/x.yaml',
      '가.yaml',
    ]);
    const parsed = JSON.parse(JSON.stringify(bundle)) as Record<string, string>;
    expect(Object.keys(parsed)).toEqual(Object.keys(bundle));
    expect(parsed['b/x.yaml']).toBe('﻿id: x\r\n');
  });

  test('sorts whole paths by code units, not folder by folder or by code points', () => {
    temporary = mkdtempSync(join(tmpdir(), 'erdmaker-web-example-'));
    // '-' (U+002D) sorts before '/' (U+002F): a-b.yaml comes before a/x.yaml,
    // though a walk folder by folder reaches a/ first.
    mkdirSync(join(temporary, 'a'));
    writeFileSync(join(temporary, 'a', 'x.yaml'), 'x');
    writeFileSync(join(temporary, 'a-b.yaml'), 'ab');
    // U+1F600 is a surrogate pair (D83D DE00), before U+E000 by code units,
    // after it by code points and UTF-8 bytes (the order a listing gives).
    writeFileSync(join(temporary, '.yaml'), 'private');
    writeFileSync(join(temporary, '\u{1F600}.yaml'), 'emoji');
    expect(Object.keys(exampleJson(temporary))).toEqual([
      'a-b.yaml',
      'a/x.yaml',
      '\u{1F600}.yaml',
      '.yaml',
    ]);
  });

  test('the development server answers example-shop.json under any base and passes on the rest', async () => {
    const { default: config } = await import('../vite.config.ts');
    const plugins = (config.plugins ?? []).flat(4) as {
      name?: string;
      configureServer?: (server: unknown) => void;
    }[];
    const plugin = plugins.find((p) => p?.name === 'erdmaker-example');
    type Handler = (
      request: { url?: string },
      response: {
        setHeader(k: string, v: string): void;
        end(body: string): void;
      },
      next: () => void,
    ) => void;
    const handlers: Handler[] = [];
    plugin?.configureServer?.({
      middlewares: { use: (handler: Handler) => handlers.push(handler) },
    });
    expect(handlers).toHaveLength(1);
    const ask = (url: string) => {
      const answer = {
        headers: {} as Record<string, string>,
        body: undefined as string | undefined,
        next: 0,
      };
      handlers[0](
        { url },
        {
          setHeader: (k, v) => {
            answer.headers[k] = v;
          },
          end: (body) => {
            answer.body = body;
          },
        },
        () => {
          answer.next += 1;
        },
      );
      return answer;
    };
    for (const url of ['/example-shop.json', '/x/example-shop.json?v=1']) {
      const answer = ask(url);
      expect(answer.next).toBe(0);
      expect(answer.headers['content-type']).toBe('application/json');
      expect(answer.body).toBe(JSON.stringify(exampleJson(EXAMPLE_DIR)));
    }
    for (const url of [
      '/',
      '/src/main.tsx',
      '/example-shop.json.map',
      '/x?f=/example-shop.json',
    ]) {
      const answer = ask(url);
      expect(answer.next).toBe(1);
      expect(answer.body).toBeUndefined();
    }
  });

  test('the Vite plugin writes example-shop.json with that bundle into the build', async () => {
    const { default: config } = await import('../vite.config.ts');
    const plugins = (config.plugins ?? []).flat(4) as {
      name?: string;
      generateBundle?: (this: unknown) => void;
    }[];
    const plugin = plugins.find((p) => p?.name === 'erdmaker-example');
    expect(plugin).toBeDefined();
    const emitted: { type: string; fileName: string; source: string }[] = [];
    plugin?.generateBundle?.call({
      emitFile: (file: { type: string; fileName: string; source: string }) =>
        emitted.push(file),
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].type).toBe('asset');
    expect(emitted[0].fileName).toBe('example-shop.json');
    expect(emitted[0].source).toBe(JSON.stringify(exampleJson(EXAMPLE_DIR)));
  });
});
