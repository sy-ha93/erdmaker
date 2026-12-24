import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import {
  type Command,
  createEditor,
  createMemoryFileSystem,
  diffModels,
  diffProjects,
  loadModel,
  type ReadonlyModel,
} from '../index.js';

const SHOP = fileURLToPath(
  new URL('../../../../format/v0/examples/shop', import.meta.url),
);

function shopFiles(prefix = 'shop/'): Record<string, string> {
  const files: Record<string, string> = {};
  for (const name of readdirSync(SHOP, { recursive: true }) as string[]) {
    const path = join(SHOP, name);
    if (statSync(path).isFile()) {
      files[prefix + name.split('\\').join('/')] = readFileSync(path, 'utf8');
    }
  }
  return files;
}

const shop = async () =>
  (await loadModel(createMemoryFileSystem(shopFiles()), 'shop')).model;

function after(model: ReadonlyModel, ...commands: Command[]): ReadonlyModel {
  const editor = createEditor(model, {});
  for (const command of commands) {
    const result = editor.execute(command);
    if (!result.ok) throw new Error(result.message);
  }
  return editor.model;
}

describe('diffModels (F14)', () => {
  test('a model and itself, and one whose boxes moved: nothing', async () => {
    const model = await shop();
    expect(diffModels(model, model).items).toEqual([]);
    const moved = after(model, {
      type: 'layout.placeNodes',
      nodes: { order: { x: 9, y: 9 } },
    });
    expect(diffModels(model, moved).items).toEqual([]);
  });

  test('an entity added and one attribute type changed', async () => {
    const model = await shop();
    const next = after(
      model,
      { type: 'entity.create', id: 'coupon', name: '쿠폰' },
      {
        type: 'attribute.update',
        entity: 'customer',
        id: 'email',
        set: { type: { base: 'string', length: 100 } },
      },
    );
    const diff = diffModels(model, next);
    expect(diff.items).toEqual([
      {
        kind: 'entity',
        change: 'added',
        id: 'coupon',
        name: '쿠폰',
        fields: [],
        attributes: [],
        keys: [],
      },
      {
        kind: 'entity',
        change: 'modified',
        id: 'customer',
        name: '고객',
        fields: [],
        attributes: [
          {
            change: 'modified',
            id: 'email',
            name: '이메일',
            fields: [
              {
                field: 'type',
                before: { base: 'string', length: 320 },
                after: { base: 'string', length: 100 },
              },
            ],
          },
        ],
        keys: [],
      },
    ]);
    expect(diff.counts.entity).toEqual({ added: 1, removed: 0, modified: 1 });
    expect(diff.counts.attributeType).toBe(1);
    // The other way round: what was added is removed, the values swap.
    const back = diffModels(next, model);
    expect(back.counts.entity.removed).toBe(1);
    expect(back.items[1]!.attributes[0]!.fields[0]!.after).toEqual({
      base: 'string',
      length: 320,
    });
  });

  test('nested fields, the order, keys, a relationship and the dictionary', async () => {
    const model = await shop();
    const next = after(
      model,
      {
        type: 'attribute.update',
        entity: 'customer',
        id: 'email',
        set: { physical: { name: 'MAIL' } },
      },
      {
        type: 'attribute.move',
        entity: 'customer',
        id: 'email',
        before: 'cust_nm',
      },
      { type: 'key.delete', entity: 'customer', id: 'ak_email' },
      { type: 'word.create', name: '상품', abbreviation: 'PROD' },
      { type: 'entity.delete', id: 'tag' },
    );
    const { items, counts } = diffModels(model, next);
    const customer = items.find(({ id }) => id === 'customer')!;
    expect(customer.fields.map(({ field }) => field)).toEqual(['attributes']);
    expect(customer.attributes[0]!.fields).toEqual([
      { field: 'physical.name', before: 'EMAIL', after: 'MAIL' },
    ]);
    expect(customer.keys).toMatchObject([
      { change: 'removed', id: 'ak_email' },
    ]);
    expect(counts.word.added).toBe(1);
    expect(counts.entity.removed).toBe(1);
    expect(counts.relationship.removed).toBeGreaterThan(0);
    const kinds = items.map(({ kind }) => kind);
    expect(kinds.indexOf('relationship')).toBeGreaterThan(
      kinds.lastIndexOf('entity'),
    );
  });
});

describe('diffProjects (F14)', () => {
  const side = (files: Record<string, string>) => ({
    fs: createMemoryFileSystem(files),
    dir: '',
  });

  test('models are paired by id, in another folder too', async () => {
    const tiny = (id: string) =>
      `formatVersion: "0.1"\nid: ${id}\nname: ${id}\n`;
    const { models } = await diffProjects(
      side({ ...shopFiles('a/shop/'), 'gone/model.yaml': tiny('gone') }),
      side({ ...shopFiles('b/shop/'), 'new/model.yaml': tiny('new') }),
    );
    expect(models.map(({ dir, change }) => [dir, change])).toEqual([
      ['b/shop', 'both'],
      ['gone', 'removed'],
      ['new', 'added'],
    ]);
    expect(models[0]!.diff.items).toEqual([]);
  });

  test('a file that cannot be read stops the comparison', async () => {
    const files = shopFiles('');
    files['entities/tag.yaml'] = 'id: [';
    const result = await diffProjects(side(shopFiles('')), side(files));
    expect(result.models).toEqual([]);
    expect(result.issues.before).toEqual([]);
    expect(result.issues.after[0]!.file).toBe('entities/tag.yaml');
  });
});

describe('diffModels: what has no field of its own', () => {
  test('an empty object that came or went, and keys in another order', async () => {
    const model = await shop();
    const next = structuredClone(model) as unknown as {
      entities: {
        data: {
          id: string;
          physical?: object;
          attributes: { id: string; note?: string; physical?: object }[];
          keys?: { id: string; kind: string; attributes: string[] }[];
        };
      }[];
    };
    const { data } = next.entities.find(({ data }) => data.id === 'customer')!;
    const before = structuredClone(next);
    data.attributes[0]!.physical = {};
    before.entities.find(
      ({ data }) => data.id === 'customer',
    )!.data.attributes[0]!.physical = undefined;
    delete before.entities.find(({ data }) => data.id === 'customer')!.data
      .attributes[0]!.physical;
    const as = (value: unknown) => value as ReadonlyModel;
    expect(
      diffModels(as(before), as(next)).items[0]!.attributes[0]!.fields,
    ).toEqual([{ field: 'physical', after: {} }]);

    const extra = { id: 'z', kind: 'index', attributes: [] as string[] };
    const one = structuredClone(before);
    const two = structuredClone(before);
    const keysOf = (from: typeof next) =>
      from.entities.find(({ data }) => data.id === 'customer')!.data;
    keysOf(one).keys = [...(keysOf(one).keys ?? []), extra];
    keysOf(two).keys = [extra, ...(keysOf(two).keys ?? [])];
    expect(
      diffModels(as(one), as(two)).items[0]!.fields.map(({ field }) => field),
    ).toEqual(['keys']);
  });

  test('keys left out and keys written as none are told apart', async () => {
    const before = await shop();
    const out = structuredClone(before) as unknown as {
      entities: { data: { keys?: unknown[] } }[];
    };
    const none = structuredClone(out);
    delete out.entities[0]!.data.keys;
    none.entities[0]!.data.keys = [];
    const as = (model: unknown) => model as ReadonlyModel;
    expect(diffModels(as(out), as(none)).items[0]!.fields).toEqual([
      { field: 'keys', after: [] },
    ]);
  });

  test('a model with nothing but its manifest is added, or removed', async () => {
    const full = await shop();
    const bare: ReadonlyModel = {
      ...full,
      entities: [],
      relationships: [],
      subtypes: [],
      subjectAreas: [],
      layouts: [],
      dictionaries: [],
    };
    const none: ReadonlyModel = { ...bare };
    delete (none as { manifest?: unknown }).manifest;
    expect(diffModels(none, bare).items).toEqual([
      expect.objectContaining({ kind: 'model', change: 'added', id: 'shop' }),
    ]);
    expect(diffModels(bare, none).counts.model.removed).toBe(1);
  });
});
