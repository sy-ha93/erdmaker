import { afterEach, describe, expect, test, vi } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Model } from '../model/types.js';
import {
  column,
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import { shuffleModel } from '../testing/ddl/shuffle.js';
import { tableModel } from '../testing/ddl/table-model.js';
import {
  cachedExampleFiles,
  loadFiles,
  snapshotOf,
} from '../testing/editing.js';
import { validateModel } from '../validate/index.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlExport } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];
const SHUFFLES = 20;
const integer = { base: 'integer' } as const;

const example = (): Promise<Model> => loadFiles(cachedExampleFiles());

/** The models of AC-08: the example and the table model of AC-12. */
const MODELS: [string, (dialect: Dialect) => Promise<Model> | Model][] = [
  ['the example', () => example()],
  ['the table model', (dialect) => tableModel(dialect, '0123456789ab')],
];

/** `text` and `counts`: what FR-10 says only the content decides. */
const textAndCounts = ({ text, counts }: DdlExport) => ({ text, counts });

/** `model` written by `serializeModel` and read back by `loadModel`. */
async function roundTrip(model: Model): Promise<Model> {
  const files: Record<string, string> = {};
  for (const { file, text } of serializeModel(model)) files[file] = text;
  const loaded = await loadModel(createMemoryFileSystem(files), model.dir);
  expect(loaded.issues).toEqual([]);
  return loaded.model;
}

/** The `(code, severity, message)` of each issue, sorted. */
const issueSet = ({ issues }: DdlExport): string[] =>
  issues
    .map(({ code, severity, message }) =>
      JSON.stringify([code, severity, message]),
    )
    .sort();

/**
 * Warnings and errors in several files: a domain whose default holds
 * U+0000 (with another domain before it) and a column that takes it, a
 * primary key attribute without `nullable`, an attribute without a type,
 * a clash of column names, and subtype members whose places move.
 */
const mixedModel = (): Model =>
  ddlModel({
    entities: [
      table('p', [typed('id', integer)], { keys: primaryKey('id') }),
      table(
        's1',
        [
          typed('id', integer, {
            nullable: false,
            migratedFrom: migratedFrom('m1', 'id'),
          }),
          column('loose'),
        ],
        { keys: primaryKey('id') },
      ),
      table(
        's2',
        [
          typed('id', integer, {
            nullable: false,
            migratedFrom: migratedFrom('m2', 'id'),
          }),
          typed('a', integer, { physical: { name: 'x' } }),
          typed('b', integer, { physical: { name: 'x' } }),
        ],
        { keys: primaryKey('id') },
      ),
      table(
        'c',
        [
          column('v', { domain: 'bad' }),
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
          }),
        ],
        {},
      ),
    ],
    relationships: [
      relationship('r', 'p', 'c', {
        referentialIntegrity: { childInsert: 'restrict' },
      }),
    ],
    subtypes: [
      {
        id: 'st',
        supertype: 'p',
        members: [
          { id: 'm1', entity: 's1' },
          { id: 'm2', entity: 's2' },
        ],
      },
    ],
    domains: [
      { id: 'good', name: 'good', type: integer },
      {
        id: 'bad',
        name: 'bad',
        type: { base: 'string', length: 9 },
        default: 'x\u0000',
      },
    ],
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('결정성', () => {
  describe.each(DIALECTS)('%s', (dialect) => {
    describe.each(MODELS)('%s', (_, build) => {
      test('gives equal answers to two calls', async () => {
        const model = await build(dialect);
        const first = exportDdl(model, ddlDialects[dialect]);
        expect(first.text).not.toBe('');
        expect(exportDdl(model, ddlDialects[dialect])).toEqual(first);
      });

      test('gives the same text and counts after a write and a read', async () => {
        const model = await build(dialect);
        const read = await roundTrip(model);
        expect(textAndCounts(exportDdl(read, ddlDialects[dialect]))).toEqual(
          textAndCounts(exportDdl(model, ddlDialects[dialect])),
        );
      });

      test(`gives the same text and counts for ${SHUFFLES} shuffles`, async () => {
        const model = await build(dialect);
        const expected = textAndCounts(exportDdl(model, ddlDialects[dialect]));
        for (let seed = 1; seed <= SHUFFLES; seed += 1) {
          const shuffled = shuffleModel(model, seed);
          expect(validateModel(shuffled)).toEqual(validateModel(model));
          expect(
            textAndCounts(exportDdl(shuffled, ddlDialects[dialect])),
          ).toEqual(expected);
        }
      });

      test('gives the same answer when Date.now and Math.random throw', async () => {
        const model = await build(dialect);
        const expected = exportDdl(model, ddlDialects[dialect]);
        vi.spyOn(Date, 'now').mockImplementation(() => {
          throw new Error('Date.now');
        });
        vi.spyOn(Math, 'random').mockImplementation(() => {
          throw new Error('Math.random');
        });
        expect(exportDdl(model, ddlDialects[dialect])).toEqual(expected);
      });
    });

    test('shuffles the subtype members and the domains so that their places change', () => {
      const model = mixedModel();
      const places = new Set<string>();
      for (let seed = 1; seed <= SHUFFLES; seed += 1) {
        const shuffled = shuffleModel(model, seed);
        places.add(
          shuffled.subtypes[0]!.data.members.map((one) => one.id).join(),
        );
        expect(
          shuffled.dictionaries[0]!.data.domains!.map((one) => one.id),
        ).toEqual(['bad', 'good']);
      }
      expect(places).toEqual(new Set(['m1,m2', 'm2,m1']));
    });

    test(`gives the same issues by code, severity and message for ${SHUFFLES} shuffles`, () => {
      const model = mixedModel();
      expect(validateModel(model)).toEqual([]);
      const expected = exportDdl(model, ddlDialects[dialect]);
      const codes = expected.issues.map((issue) => issue.code);
      expect(codes).toContain('unencodable-text');
      expect(codes).toContain('nullable-primary-key');
      expect(codes).toContain('no-type');
      expect(codes).toContain('duplicate-name');
      expect(codes).toContain('referential-action-not-expressed');
      const bad = expected.issues.find(
        (issue) => issue.code === 'unencodable-text',
      )!;
      expect(bad.path).toBe('/domains/1/default');
      for (let seed = 1; seed <= SHUFFLES; seed += 1) {
        const result = exportDdl(
          shuffleModel(model, seed),
          ddlDialects[dialect],
        );
        expect(issueSet(result)).toEqual(issueSet(expected));
        expect(textAndCounts(result)).toEqual(textAndCounts(expected));
        const moved = result.issues.find(
          (issue) => issue.code === 'unencodable-text',
        )!;
        expect(moved.path).toBe('/domains/0/default');
        expect(moved.message).toBe(bad.message);
      }
    });

    test('keeps the text when fields the export does not read change', async () => {
      const model = await example();
      const changed = snapshotOf(model);
      for (const { data } of changed.entities) {
        data.definition = 'changed';
        data.ext = { tool: { changed: true } };
        for (const attribute of data.attributes) {
          attribute.definition = 'changed';
        }
      }
      for (const { data } of changed.relationships) {
        data.verbPhrase = {
          parentToChild: '바꿨다',
          childToParent: '바뀌었다',
        };
      }
      for (const { data } of changed.dictionaries) {
        for (const domain of data.domains ?? []) {
          domain.validValues = [{ value: 'Z', meaning: '바뀐 값' }];
        }
      }
      changed.subjectAreas = [];
      changed.layouts = [];
      expect(validateModel(changed)).toEqual([]);
      expect(exportDdl(changed, ddlDialects[dialect]).text).toBe(
        exportDdl(model, ddlDialects[dialect]).text,
      );
    });

    test('changes the text when two attributes of order change places', async () => {
      const model = await example();
      const swapped = snapshotOf(model);
      const order = swapped.entities.find(({ data }) => data.id === 'order')!;
      const [first, second] = order.data.attributes;
      order.data.attributes[0] = second!;
      order.data.attributes[1] = first!;
      expect(validateModel(swapped)).toEqual([]);
      const text = exportDdl(swapped, ddlDialects[dialect]).text;
      expect(text).not.toBe('');
      expect(text).not.toBe(exportDdl(model, ddlDialects[dialect]).text);
    });
  });
});
