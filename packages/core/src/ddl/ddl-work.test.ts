import { beforeEach, describe, expect, test, vi } from 'vitest';
import { indexOf } from '../command/dictionary/index-cache.js';
import { noteWork } from '../command/work.js';
import type {
  AttributeData,
  DictionaryData,
  EntityData,
  Model,
  ModelItem,
  RelationshipData,
} from '../model/types.js';
import { field, indexed, listed } from '../validate/plain.js';
import { bigDdlModel } from '../testing/ddl/big-model.js';
import { ddlModel, primaryKey, table, typed } from '../testing/ddl/models.js';
import { DDL_WORK_KINDS } from '../testing/ddl-work.js';
import { workByKind } from '../testing/dictionary-work.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlExport } from './types.js';

vi.mock('../command/work.js', () => ({ noteWork: vi.fn() }));
vi.mock('../command/dictionary/index-cache.js', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../command/dictionary/index-cache.js')
    >();
  return { ...actual, indexOf: vi.fn(actual.indexOf) };
});

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
  vi.mocked(indexOf).mockClear();
});

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];
/** The most the work may grow when the case doubles (FR-14, AC-13). */
const MAX_RATIO = 2.2;
const integer = { base: 'integer' } as const;

interface Measured {
  result: DdlExport;
  /** The cells of each kind reported. */
  cells: Map<string, number>;
  /** The cells of the four DDL kinds together. */
  ddl: number;
  /** The calls of `indexOf`. */
  indexes: number;
}

/** One export of `model` with the work it reported. */
function measure(model: Model, dialect: Dialect): Measured {
  vi.mocked(noteWork).mockClear();
  vi.mocked(indexOf).mockClear();
  const result = exportDdl(model, ddlDialects[dialect]);
  const cells = workByKind(
    vi.mocked(noteWork).mock.calls as unknown as [string, number][],
  );
  let ddl = 0;
  for (const [kind, count] of cells) {
    if (DDL_WORK_KINDS.has(kind)) ddl += count;
  }
  return { result, cells, ddl, indexes: vi.mocked(indexOf).mock.calls.length };
}

/**
 * From the model's data, apart from the product: the entities, their
 * attributes, the attributes of their keys, the relationships and subtype
 * members, and the `migratedFrom` entries (the objects of FR-14).
 */
function objectsOf(model: Model): number {
  let count = 0;
  for (const { data } of model.entities) {
    count += 1;
    for (const [, attribute] of indexed(field(data, 'attributes'))) {
      count += 1 + listed(field(attribute, 'migratedFrom')).length;
    }
    for (const [, key] of indexed(field(data, 'keys'))) {
      count += listed(field(key, 'attributes')).length;
    }
  }
  count += model.relationships.length;
  for (const { data } of model.subtypes) {
    count += listed(field(data, 'members')).length;
  }
  return count;
}

/**
 * The case at `n` and at `2n`: each has no lower-bound miss, then the DDL
 * cells of `2n` over those of `n` are at most `MAX_RATIO`.
 */
function expectLinear(
  make: (n: number) => Model,
  n: number,
  dialect: Dialect,
  check: (measured: Measured, model: Model, size: number) => void,
): void {
  const sizes = [n, 2 * n] as const;
  const totals: number[] = [];
  for (const size of sizes) {
    const model = make(size);
    const measured = measure(model, dialect);
    expect(measured.ddl).toBeGreaterThan(0);
    check(measured, model, size);
    totals.push(measured.ddl);
  }
  const [small, large] = totals as [number, number];
  expect(
    large / small,
    `${large} cells at ${sizes[1]} against ${small} at ${sizes[0]}`,
  ).toBeLessThanOrEqual(MAX_RATIO);
}

/** No issue, and at least the objects of the model counted as `ddl-object`. */
function clean(measured: Measured, model: Model): void {
  expect(measured.result.issues).toEqual([]);
  expect(measured.cells.get('ddl-object') ?? 0).toBeGreaterThanOrEqual(
    objectsOf(model),
  );
}

/** One table `t` of `n` integer columns `c<i>`, all in its primary key. */
function wideTable(n: number): Model {
  const attributes: AttributeData[] = [];
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) {
    attributes.push(typed(`c${i}`, integer, { nullable: false }));
    ids.push(`c${i}`);
  }
  return ddlModel({
    entities: [table('t', attributes, { keys: primaryKey(...ids) })],
  });
}

/** One parent `p` and `n` children `c<i>`, each through its own relationship `r<i>`. */
function oneParent(n: number): Model {
  const entities: EntityData[] = [
    table('p', [typed('id', integer, { nullable: false })], {
      keys: primaryKey('id'),
    }),
  ];
  const relationships: RelationshipData[] = [];
  for (let i = 0; i < n; i += 1) {
    entities.push(
      table(
        `c${i}`,
        [
          typed('cid', integer, { nullable: false }),
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: [{ relationship: `r${i}`, attribute: 'id' }],
          }),
        ],
        { keys: primaryKey('cid') },
      ),
    );
    relationships.push({
      id: `r${i}`,
      kind: 'non-identifying',
      parent: 'p',
      child: `c${i}`,
    });
  }
  return ddlModel({ entities, relationships });
}

/**
 * One child `c` of `n` parents `p<i>`: `c.p<i>` is migrated from `p<i>.id`
 * through `r<i>`, so the child has `n` migrated attributes to find (the
 * map of the child's (link, parent attribute), FR-14).
 */
function oneChild(n: number): Model {
  const entities: EntityData[] = [];
  const relationships: RelationshipData[] = [];
  const attributes: AttributeData[] = [
    typed('cid', integer, { nullable: false }),
  ];
  for (let i = 0; i < n; i += 1) {
    entities.push(
      table(`p${i}`, [typed('id', integer, { nullable: false })], {
        keys: primaryKey('id'),
      }),
    );
    attributes.push(
      typed(`p${i}`, integer, {
        rolenamed: true,
        migratedFrom: [{ relationship: `r${i}`, attribute: 'id' }],
      }),
    );
    relationships.push({
      id: `r${i}`,
      kind: 'non-identifying',
      parent: `p${i}`,
      child: 'c',
    });
  }
  entities.push(table('c', attributes, { keys: primaryKey('cid') }));
  return ddlModel({ entities, relationships });
}

/** One table of `n` pairs of attributes `a<i>`, `b<i>` with the same column name `C<i>`. */
function samePairs(n: number): Model {
  const attributes: AttributeData[] = [];
  for (let i = 0; i < n; i += 1) {
    attributes.push(typed(`a${i}`, integer, { physical: { name: `C${i}` } }));
    attributes.push(typed(`b${i}`, integer, { physical: { name: `C${i}` } }));
  }
  return ddlModel({ entities: [table('t', attributes)] });
}

/**
 * `files` dictionary files `dictionary/d<j>.yaml` of one domain `d<j>`
 * each, and 3,000 attributes, thirty to an entity, using the domains
 * `d0` to `d199` in turn: the same attributes whatever the number of files.
 */
function manyDictionaries(files: number): Model {
  const dictionaries: ModelItem<DictionaryData>[] = [];
  for (let j = 0; j < files; j += 1) {
    dictionaries.push({
      file: `dictionary/d${j}.yaml`,
      data: {
        domains: [{ id: `d${j}`, name: `도메인 ${j}`, type: integer }],
      } as DictionaryData,
    });
  }
  const entities: EntityData[] = [];
  for (let e = 0; e < 100; e += 1) {
    const attributes: AttributeData[] = [];
    for (let k = 0; k < 30; k += 1) {
      const i = e * 30 + k;
      attributes.push({
        id: `a${k}`,
        name: `a${k}`,
        physical: { name: `a${k}` },
        domain: `d${i % 200}`,
      });
    }
    entities.push(table(`e${e}`, attributes));
  }
  return ddlModel({ entities, dictionaries });
}

/** One table of 1,000 columns whose names (the comments) are `length` code points long. */
function longComments(length: number): Model {
  const attributes: AttributeData[] = [];
  for (let i = 0; i < 1000; i += 1) {
    const prefix = String(i).padStart(4, '0');
    attributes.push(
      typed(`c${i}`, integer, {
        name: prefix + '가'.repeat(length - prefix.length),
      }),
    );
  }
  return ddlModel({ entities: [table('t', attributes)] });
}

describe('DDL 일의 양', () => {
  describe.each(DIALECTS)('%s', (dialect) => {
    test('500 and 1,000 entities of the FR-14 shape: at least the objects of the model, and at most 2.2 times the cells when doubled', () => {
      expectLinear(bigDdlModel, 500, dialect, (measured, model, size) => {
        clean(measured, model);
        expect(measured.result.counts.tables).toBe(size);
        // The lower bound of the case, from its shape: 15 attributes to an entity.
        expect(measured.cells.get('ddl-object') ?? 0).toBeGreaterThanOrEqual(
          15 * size,
        );
      });
    });

    test('one table of 1,000 and 2,000 columns, all in one key: at least the attributes and the key attributes, and at most 2.2 times when doubled', () => {
      expectLinear(wideTable, 1000, dialect, (measured, model, size) => {
        clean(measured, model);
        expect(measured.result.counts.columns).toBe(size);
        expect(measured.cells.get('ddl-object') ?? 0).toBeGreaterThanOrEqual(
          2 * size,
        );
      });
    });

    test('one parent of 1,000 and 2,000 children: at least the links, and at most 2.2 times when doubled', () => {
      expectLinear(oneParent, 1000, dialect, (measured, model, size) => {
        clean(measured, model);
        expect(measured.result.counts.foreignKeys).toBe(size);
        expect(measured.cells.get('ddl-object') ?? 0).toBeGreaterThanOrEqual(
          model.relationships.length,
        );
      });
    });

    test('one child of 1,000 and 2,000 parents: at least the links and the migrated attributes, and at most 2.2 times when doubled', () => {
      expectLinear(oneChild, 1000, dialect, (measured, model, size) => {
        clean(measured, model);
        expect(measured.result.counts.foreignKeys).toBe(size);
        expect(measured.cells.get('ddl-object') ?? 0).toBeGreaterThanOrEqual(
          2 * size,
        );
      });
    });

    test('1,000 and 2,000 pairs of the same column name: at least one issue a pair, and at most 2.2 times when doubled', () => {
      expectLinear(samePairs, 1000, dialect, (measured, _model, size) => {
        const { issues } = measured.result;
        expect(issues).toHaveLength(size);
        for (const issue of issues) expect(issue.code).toBe('duplicate-name');
        expect(measured.cells.get('ddl-issue') ?? 0).toBeGreaterThanOrEqual(
          size,
        );
        expect(measured.cells.get('ddl-name') ?? 0).toBeGreaterThanOrEqual(
          2 * size,
        );
      });
    });

    test('200 and 400 dictionary files under the same 3,000 attributes: indexOf once each, and the same DDL cells', () => {
      const small = manyDictionaries(200);
      const large = manyDictionaries(400);
      const [a, b] = [measure(small, dialect), measure(large, dialect)];
      for (const [measured, model] of [
        [a, small],
        [b, large],
      ] as const) {
        clean(measured, model);
        expect(measured.result.counts.columns).toBe(3000);
        expect(measured.indexes).toBe(1);
        expect(measured.ddl).toBeGreaterThanOrEqual(objectsOf(model));
      }
      expect(b.ddl).toBe(a.ddl);
      for (const kind of DDL_WORK_KINDS) {
        expect(b.cells.get(kind), kind).toBe(a.cells.get(kind));
      }
    });
  });

  // PostgreSQL has no comment limit: MySQL's 1,024 makes 2,000 an error and no text.
  test('postgresql: 1,000 columns of 1,000- and 2,000-character comments: at least the comments in the text, and at most 2.2 times when doubled', () => {
    expectLinear(
      (length) => longComments(length),
      1000,
      'postgresql',
      (measured, model, length) => {
        clean(measured, model);
        expect(measured.result.text.length).toBeGreaterThanOrEqual(
          1000 * length,
        );
        expect(measured.cells.get('ddl-text') ?? 0).toBeGreaterThanOrEqual(
          1000 * length,
        );
      },
    );
  });
});
