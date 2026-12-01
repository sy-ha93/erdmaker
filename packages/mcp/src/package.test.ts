import { readFileSync } from 'node:fs';
import { commandSchemas } from '@erdmaker/core';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { afterEach, describe, expect, test, vi } from 'vitest';

interface PackageJson {
  private?: unknown;
  license?: unknown;
  type?: unknown;
  bin?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as PackageJson;

const commonSchema = JSON.parse(
  readFileSync(
    new URL('../../../format/v0/schema/common.schema.json', import.meta.url),
    'utf8',
  ),
) as Record<string, unknown>;

describe('패키지', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('has exactly the dependencies of FR-01', () => {
    expect(pkg.dependencies).toEqual({
      '@erdmaker/core': 'workspace:*',
      '@modelcontextprotocol/server': '^2.4.0',
      ajv: '^8.20.0',
    });
    expect(pkg.devDependencies).toEqual({
      '@modelcontextprotocol/client': '^2.4.0',
    });
  });

  test('stays a private Apache-2.0 ES module package', () => {
    expect(pkg.private).toBe(true);
    expect(pkg.license).toBe('Apache-2.0');
    expect(pkg.type).toBe('module');
  });

  test('has the bin erdmaker-mcp at dist/bin.js (FR-01)', () => {
    expect(pkg.bin).toEqual({ 'erdmaker-mcp': 'dist/bin.js' });
  });

  test('compiles a command schema with Ajv2020 without writing to the console', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (name) => vi.spyOn(console, name).mockImplementation(() => undefined),
    );
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    ajv.addSchema(commonSchema);
    const validate = ajv.compile(commandSchemas['attribute.create']);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();

    expect(
      validate({
        type: 'attribute.create',
        entity: 'order',
        name: '메모',
        dataType: { base: 'string', length: 200 },
      }),
    ).toBe(true);
    expect(validate({ type: 'attribute.create', entity: 'order' })).toBe(false);
    expect(validate.errors?.map((e) => e.message)).toEqual([
      "must have required property 'name'",
    ]);
  });
});
