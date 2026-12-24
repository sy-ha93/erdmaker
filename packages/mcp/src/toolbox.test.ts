import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createEditor,
  createMemoryFileSystem,
  loadModel,
  type FileSystemAdapter,
} from '@erdmaker/core';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { createToolbox, type Toolbox } from './toolbox.js';

const SRC = fileURLToPath(new URL('./', import.meta.url));

const MODEL = {
  'model.yaml':
    'formatVersion: "0.1"\nid: m\nname: M\ntargets:\n  - dbms: postgresql\n',
};

function start(): { fs: FileSystemAdapter; box: Toolbox } {
  const fs = createMemoryFileSystem(MODEL);
  const box = createToolbox({
    fs,
    now: () => new Date('2026-12-23T00:00:00Z'),
    random: () => 'abcdef',
  });
  return { fs, box };
}

const customer = {
  id: 'customer',
  name: '고객',
  attributes: [
    { id: 'no', name: '번호', dataType: { base: 'integer' }, primaryKey: true },
  ],
};

describe('도구 상자 (화면의 AI 대화)', () => {
  test('has every tool but apply_changeset, with no envelope field and no word of applying', () => {
    const { box } = start();
    expect(box.tools).toHaveLength(28);
    for (const { name, description, inputSchema } of box.tools) {
      expect(name).not.toBe('apply_changeset');
      expect(description, name).not.toMatch(/apply_changeset|auto-apply/);
      expect(inputSchema.type, name).toBe('object');
      const fields = Object.keys(inputSchema.properties as object);
      for (const field of ['model', 'changeset', 'newChangeset', 'title']) {
        expect(fields, name).not.toContain(field);
      }
    }
  });

  test('edits gather in one proposal the read tools see; the model files stay; the commands run on an editor', async () => {
    const { fs, box } = start();
    expect(await box.proposal()).toBeNull();
    expect((await box.call('create_entity', customer)).ok).toBe(true);
    const more = await box.call('add_attribute', {
      entity: 'customer',
      name: '이름',
      dataType: { base: 'string', length: 100 },
    });
    expect(more.ok).toBe(true);
    const seen = await box.call('get_entity', { entity: 'customer' });
    expect(seen.text).toContain('이름');

    const { model } = await loadModel(fs, '');
    expect(model.entities).toEqual([]);
    const proposal = await box.proposal();
    if (!proposal?.ok) throw new Error('no proposal');
    expect(proposal.changes).toEqual([
      {
        change: 'added',
        kind: 'entity',
        id: 'customer',
        file: 'entities/customer.yaml',
      },
    ]);
    const ran = createEditor(model).execute({
      type: 'batch',
      commands: proposal.commands,
    });
    expect(ran.ok && ran.model.entities[0]?.data.attributes).toHaveLength(2);
  });

  test('a read asked while the first edit runs sees that edit', async () => {
    const { box } = start();
    const [, seen] = await Promise.all([
      box.call('create_entity', customer),
      box.call('get_entity', { entity: 'customer' }),
    ]);
    expect(seen).toMatchObject({ ok: true });
  });

  test('envelope fields a model makes up are dropped, and a refusal is text', async () => {
    const { box } = start();
    const made = await box.call('create_entity', {
      ...customer,
      model: 'nowhere',
      changeset: 'x',
    });
    expect(made.ok).toBe(true);
    for (const [name, input] of [
      ['create_entity', customer],
      ['create_entity', {}],
      ['create_entity', 'text'],
      ['apply_changeset', {}],
      ['nothing', {}],
    ] as const) {
      const result = await box.call(name, input);
      expect(result.ok, name).toBe(false);
      expect(result.text).toMatch(/^[a-z-]+: /);
    }
  });

  test('a proposal the model outgrew says why; discarding starts over', async () => {
    const { fs, box } = start();
    await box.call('create_entity', customer);
    await fs.writeText(
      'entities/customer.yaml',
      'id: customer\nname: 다른 고객\nattributes:\n  - id: a\n    name: A\n    type:\n      base: integer\n',
    );
    const stale = await box.proposal();
    expect(stale).toMatchObject({ ok: false });
    expect(stale?.ok === false && stale.message).toContain('customer');
    await box.discard();
    expect(await box.proposal()).toBeNull();
    const again = await box.call('create_entity', {
      ...customer,
      id: 'client',
    });
    expect(again.ok).toBe(true);
  });

  test('takes nothing of Node and nothing of the MCP SDK at run time', () => {
    const seen = new Set<string>();
    const outside = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      // As it is built: imports of types alone are gone.
      const { outputText } = ts.transpileModule(
        readFileSync(`${SRC}${file}`, 'utf8'),
        { compilerOptions: { module: ts.ModuleKind.ESNext } },
      );
      for (const { fileName } of ts.preProcessFile(outputText).importedFiles) {
        if (fileName.startsWith('.')) {
          visit(
            posix.join(posix.dirname(file), fileName).replace(/\.js$/, '.ts'),
          );
        } else outside.add(fileName);
      }
    };
    visit('toolbox.ts');
    expect([...outside].sort()).toEqual(['@erdmaker/core', 'ajv/dist/2020.js']);
  });
});
