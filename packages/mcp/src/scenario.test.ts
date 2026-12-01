import { ddlDialects, exportDdl, loadModel } from '@erdmaker/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { serve, type Called, type Served } from '../testing/connect.js';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  readAll,
  type Files,
} from '../testing/files.js';
import { changesetFile, D4, D5, D_ID, over } from '../testing/fixtures.js';
import type { CountingFs } from '../testing/fs.js';

// Appendix D, calls 1 to 12, through the SDK client over the in-memory
// transport (FR-14 "시나리오"), on a counting adapter (FR-13 5).

type Json = Record<string, unknown>;

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };
const CHANGESET_FILE = `.erdmaker/changesets/${D_ID}.json`;

const bytes = (text: string): number => Buffer.byteLength(text, 'utf8');
const value = (called: Called) => called.structuredContent as Json;

/** The adapter calls that write (`writeText`, `remove`) among `calls`. */
const writes = (calls: readonly string[]) =>
  calls.filter(
    (call) => call.startsWith('writeText ') || call.startsWith('remove '),
  );

describe('AC-01 수용 시나리오 (부록 D)', () => {
  let c: Served<CountingFs>;
  const step: Called[] = [];
  /** Every file after call 5, and the adapter calls up to then. */
  let afterEdits: Files;
  let editCalls: string[];
  /** The adapter calls of call 9 (`apply_changeset`), and after it. */
  let applyCalls: string[];
  let laterCalls: string[];
  let afterApply: Files;
  let mysql: Called;

  beforeAll(async () => {
    c = await serve(over(exampleCopy()));
    step[1] = await c.call('search_model', {
      query: '주문',
      kinds: ['entity'],
    });
    step[2] = await c.call('get_entity', { entity: 'order' });
    step[3] = await c.call('lookup_term', { name: '배송번호' });
    step[4] = await c.call('create_entity', D4);
    step[5] = await c.call('create_relationship', D5);
    editCalls = [...c.fs.calls];
    afterEdits = await readAll(c.fs);
    const beforeRead = c.fs.calls.length;
    step[7] = await c.call('get_entity', { entity: 'delivery' });
    step[8] = await c.call('get_entity', {
      entity: 'delivery',
      changeset: D_ID,
    });
    const beforeApply = c.fs.calls.length;
    expect(writes(c.fs.calls.slice(beforeRead))).toEqual([]);
    step[9] = await c.call('apply_changeset', {});
    applyCalls = c.fs.calls.slice(beforeApply);
    afterApply = await readAll(c.fs);
    const afterApplyAt = c.fs.calls.length;
    step[10] = await c.call('validate_model', {});
    step[11] = await c.call('generate_ddl', { dialect: 'postgresql' });
    mysql = await c.call('generate_ddl', { dialect: 'mysql' });
    step[12] = await c.call('apply_changeset', {});
    laterCalls = c.fs.calls.slice(afterApplyAt);
  });

  afterAll(async () => {
    await c?.close();
  });

  test('AC-01 1. search_model: order is among the entity results', () => {
    expect(step[1]!.isError).toBe(false);
    expect(value(step[1]!).results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'entity',
          id: 'order',
          name: '주문',
          physicalName: 'ORDERS',
        }),
      ]),
    );
  });

  test('AC-01 2. get_entity order: its first key is the primary key on ord_no', () => {
    expect(step[2]!.isError).toBe(false);
    const entity = value(step[2]!).entity as { keys: Json[] };
    expect(entity.keys[0]).toEqual({
      id: 'pk',
      kind: 'primary',
      attributes: ['ord_no'],
    });
  });

  test('AC-01 3. lookup_term 배송번호: unmatched', () => {
    expect(step[3]!.isError).toBe(false);
    expect((value(step[3]!).naming as Json).status).toBe('unmatched');
  });

  test('AC-01 4. create_entity: a new changeset of four commands, one pending entity', async () => {
    expect(step[4]!.isError).toBe(false);
    const done = value(step[4]!);
    expect(done.applied).toBe(false);
    expect(done.changeset).toEqual({
      id: '20261201t093012z-3f9a1c',
      file: '.erdmaker/changesets/20261201t093012z-3f9a1c.json',
      commands: 4,
      created: true,
    });
    expect((done.added as Json[]).map((command) => command.id)).toEqual([
      'delivery',
      'dlvr_no',
      'dlvr_dtm',
      'pk',
    ]);
    expect(done.pending).toEqual([
      {
        change: 'added',
        kind: 'entity',
        id: 'delivery',
        file: 'entities/delivery.yaml',
      },
    ]);
  });

  test('AC-01 4. the file after create_entity has empty generated and generatedKeys', async () => {
    const files = memoryFs(exampleCopy());
    const again = await serve(files);
    try {
      await again.call('create_entity', D4);
      const written = JSON.parse(
        await files.readText(changesetFile(D_ID)),
      ) as Json;
      expect(written.generated).toEqual([]);
      expect(written.generatedKeys).toEqual([]);
    } finally {
      await again.close();
    }
  });

  test('AC-01 5. create_relationship: the same changeset, five commands, ord_no migrated, two pending', () => {
    expect(step[5]!.isError).toBe(false);
    const done = value(step[5]!) as Json & {
      added: Json[];
      result: { child: { attributes: Json[] } };
    };
    expect(done.changeset).toEqual({
      id: D_ID,
      file: CHANGESET_FILE,
      commands: 5,
      created: false,
    });
    expect(done.added[0]!.id).toBe('order_delivery');
    expect(done.result.child.attributes.at(-1)).toMatchObject({
      id: 'ord_no',
      name: '주문번호',
      migratedFrom: [{ relationship: 'order_delivery', attribute: 'ord_no' }],
    });
    expect(
      (done.pending as Json[]).map((item) => [item.change, item.file]),
    ).toEqual([
      ['added', 'entities/delivery.yaml'],
      ['added', 'relationships/order_delivery.yaml'],
    ]);
  });

  test('AC-01 6. the changeset file is appendix D.6 to the byte (1,484 bytes)', () => {
    expect(afterEdits[CHANGESET_FILE]).toBe(D6_TEXT);
    expect(bytes(afterEdits[CHANGESET_FILE]!)).toBe(1484);
  });

  test('AC-01 6. .erdmaker/.gitignore is "*\\n" and every other file is the example to the byte', () => {
    expect(afterEdits['.erdmaker/.gitignore']).toBe('*\n');
    const rest = { ...afterEdits };
    delete rest[CHANGESET_FILE];
    delete rest['.erdmaker/.gitignore'];
    expect(rest).toEqual(exampleCopy());
  });

  test('AC-01 7. get_entity delivery without the changeset: not-found', () => {
    expect(step[7]!.isError).toBe(true);
    expect((value(step[7]!).error as Json).code).toBe('not-found');
  });

  test('AC-01 8. get_entity delivery with the changeset: dlvr_no, dlvr_dtm, ord_no', () => {
    expect(step[8]!.isError).toBe(false);
    const entity = value(step[8]!).entity as { attributes: Json[] };
    expect(entity.attributes.map((attribute) => attribute.id)).toEqual([
      'dlvr_no',
      'dlvr_dtm',
      'ord_no',
    ]);
  });

  test('AC-01 9. apply_changeset: five commands, two files written, the changeset file gone', () => {
    expect(step[9]!.isError).toBe(false);
    expect(value(step[9]!)).toEqual({
      model: HEAD,
      applied: true,
      changeset: D_ID,
      commands: 5,
      written: ['entities/delivery.yaml', 'relationships/order_delivery.yaml'],
      removed: [],
      issues: { errors: 0, warnings: 0 },
    });
    expect(Object.keys(afterApply)).not.toContain(CHANGESET_FILE);
    expect(
      Object.keys(afterApply).filter((path) => path.startsWith('.erdmaker/')),
    ).toEqual(['.erdmaker/.gitignore']);
  });

  test('AC-01 10. validate_model: ok, 11 entities, 12 relationships', () => {
    expect(step[10]!.isError).toBe(false);
    const done = value(step[10]!) as Json & {
      models: { counts: Json }[];
    };
    expect(done.ok).toBe(true);
    expect(done.models[0]!.counts).toMatchObject({
      entities: 11,
      relationships: 12,
    });
  });

  test('AC-01 11. generate_ddl postgresql: 197 lines, 11 tables, 38 columns, 13 foreign keys, 7,061 bytes', () => {
    expect(step[11]!.isError).toBe(false);
    const done = value(step[11]!);
    expect(done.totalLines).toBe(197);
    expect(done.counts).toMatchObject({
      tables: 11,
      columns: 38,
      foreignKeys: 13,
    });
    expect(bytes(done.text as string)).toBe(7061);
  });

  test('AC-01 11. generate_ddl mysql: the counts of D.11 and the text of exportDdl on the written files', async () => {
    expect(mysql.isError).toBe(false);
    const loaded = await loadModel(memoryFs(afterApply), '');
    const exported = exportDdl(
      loaded.model,
      ddlDialects.mysql,
      loaded.positions,
    );
    const done = value(mysql);
    expect(done.counts).toEqual(exported.counts);
    expect(done.counts).toMatchObject({
      tables: 11,
      columns: 38,
      foreignKeys: 13,
    });
    expect(done.text).toBe(exported.text);
    expect(done.totalLines).toBe(exported.text.split('\n').length - 1);
  });

  test('AC-01 12. apply_changeset again: changeset-not-found, nothing pending', () => {
    expect(step[12]!.isError).toBe(true);
    expect(value(step[12]!).error).toMatchObject({
      code: 'changeset-not-found',
      message: 'No open changeset for model ".". Pending: none',
    });
  });

  describe('AC-03 코어만 부르는 것: 기록하는 어댑터 (FR-13의 5)', () => {
    test('AC-03 before the apply only files under .erdmaker/ were written, nothing removed', () => {
      expect(writes(editCalls)).toEqual([
        'writeText .erdmaker/.gitignore',
        `writeText ${CHANGESET_FILE}`,
        `writeText ${CHANGESET_FILE}`,
      ]);
    });

    test('AC-03 the apply wrote exactly its written files, then removed the changeset file; nothing after', () => {
      const written = (value(step[9]!).written as string[]).map(
        (path) => `writeText ${path}`,
      );
      expect(writes(applyCalls)).toEqual([
        ...written,
        `remove ${CHANGESET_FILE}`,
      ]);
      expect(writes(laterCalls)).toEqual([]);
    });
  });
});
