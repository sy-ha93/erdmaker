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
