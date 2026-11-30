import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { serializeModel } from '../model/serialize.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { validateModel } from '../validate/index.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

const golden = (dialect: DdlImportDialect): string =>
  readFileSync(
    new URL(`../ddl/golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

/** Runs the import and checks the model is there and valid. */
const run = (
  text: string,
  dialect: DdlImportDialect,
  subjectAreas?: boolean,
): DdlImport => {
  const result = importDdl(
    text,
    dialect,
    subjectAreas === undefined ? undefined : { subjectAreas },
  );
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  expect(
    validateModel(result.model!).filter((i) => i.severity === 'error'),
  ).toEqual([]);
  return result;
};

/** The subject areas as file and data, in the model's order. */
const areasOf = (result: DdlImport) =>
  result.model!.subjectAreas.map(({ file, data }) => ({ file, ...data }));

const area = (
  id: string,
  name: string,
  entities: string[],
  more: { group?: string; order?: number } = {},
) => ({ file: `subject-areas/${id}.yaml`, id, name, ...more, entities });

/** `CREATE TABLE <name> (id int);` for each name. */
const tables = (...names: string[]) =>
  names.map((name) => `CREATE TABLE ${name} (id int);`).join('\n');

/** Every entity is in exactly one area. */
const exactlyOne = (result: DdlImport) => {
  const seen = new Map<string, number>();
  for (const { data } of result.model!.subjectAreas) {
    for (const id of data.entities) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  const ids = result.model!.entities.map((e) => e.data.id);
  expect([...seen.keys()].sort()).toEqual([...ids].sort());
  expect([...seen.values()].every((n) => n === 1)).toBe(true);
};

describe('스키마와 주제영역', () => {
  describe('schemas and areaGroups', () => {
    const twoSchemas = {
      postgresql: tables('crm.member', 'sales.member', 'sales.orders'),
      mysql: tables('crm.member', 'sales.member', 'sales.orders'),
    };

    test.each(both)('%s: two schemas, two groups, an area each', (dialect) => {
      const result = run(twoSchemas[dialect], dialect);
      const manifest = result.model!.manifest!.data;
      expect(manifest.schemas).toEqual([{ name: 'crm' }, { name: 'sales' }]);
      expect(manifest.areaGroups).toEqual([
        { id: 'crm', name: 'crm' },
        { id: 'sales', name: 'sales' },
      ]);
      expect(result.model!.entities.map((e) => e.data.id)).toEqual([
        'crm_member',
        'orders',
        'sales_member',
      ]);
      expect(areasOf(result)).toEqual([
        area('crm', 'crm', ['crm_member'], { group: 'crm' }),
        area('sales', 'sales', ['orders', 'sales_member'], { group: 'sales' }),
      ]);
      expect(result.counts.subjectAreas).toBe(2);
    });

    test('mysql: USE sets the schema', () => {
      const result = run(
        'USE crm; CREATE TABLE member (id int); USE sales; CREATE TABLE member (id int);',
        my,
      );
      expect(result.model!.manifest!.data.schemas).toEqual([
        { name: 'crm' },
        { name: 'sales' },
      ]);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'crm', name: 'crm' },
        { id: 'sales', name: 'sales' },
      ]);
    });

    test('postgresql: SET search_path sets the schema', () => {
      const result = run(
        'SET search_path TO crm; CREATE TABLE member (id int); SET search_path TO sales; CREATE TABLE member (id int);',
        pg,
      );
      expect(result.model!.manifest!.data.schemas).toEqual([
        { name: 'crm' },
        { name: 'sales' },
      ]);
      expect(areasOf(result).map((a) => [a.id, a.group, a.entities])).toEqual([
        ['crm', 'crm', ['crm_member']],
        ['sales', 'sales', ['sales_member']],
      ]);
    });

    test('postgresql: no schema is the unit default, named 스키마 없음, first', () => {
      const result = run(tables('s.b', 'a'), pg);
      expect(result.model!.manifest!.data.schemas).toEqual([{ name: 's' }]);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'default', name: '스키마 없음' },
        { id: 's', name: 's' },
      ]);
      expect(areasOf(result)).toEqual([
        area('default', '스키마 없음', ['a'], { group: 'default' }),
        area('s', 's', ['b'], { group: 's' }),
      ]);
    });

    test('postgresql: a schema with an empty slug is default too, after no schema', () => {
      const result = run(tables('"!!".b', 'a'), pg);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'default', name: '스키마 없음' },
        { id: 'default_2', name: '!!' },
      ]);
      expect(areasOf(result).map((a) => [a.id, a.name, a.group])).toEqual([
        ['default', '스키마 없음', 'default'],
        ['default_2', '!!', 'default_2'],
      ]);
    });

    test('postgresql: schemas a-b and a_b are the groups a_b and a_b_2', () => {
      const result = run(tables('"a-b".t', 'a_b.u'), pg);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'a_b', name: 'a-b' },
        { id: 'a_b_2', name: 'a_b' },
      ]);
    });

    test('postgresql: "Shop".a and shop.b are two schemas', () => {
      const result = run(tables('"Shop".a', 'shop.b'), pg);
      expect(result.model!.manifest!.data.schemas).toEqual([
        { name: 'Shop' },
        { name: 'shop' },
      ]);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'shop', name: 'Shop' },
        { id: 'shop_2', name: 'shop' },
      ]);
    });

    test('mysql: the spelling of the first table made (decision 54)', () => {
      const result = run(
        'USE Shop; CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE shop.b (id int, FOREIGN KEY (id) REFERENCES SHOP.a (id));',
        my,
      );
      const model = result.model!;
      expect(model.manifest!.data.schemas).toEqual([{ name: 'Shop' }]);
      expect(model.entities.map((e) => e.data.physical?.schema)).toEqual([
        'Shop',
        'Shop',
      ]);
      expect(model.relationships).toHaveLength(1);
      expect(model.manifest!.data.areaGroups).toBeUndefined();
    });

    test('mysql: the group name is the schema as first made', () => {
      const result = run(
        'CREATE TABLE Shop.a (id int); CREATE TABLE SHOP.b (id int); CREATE TABLE x.c (id int);',
        my,
      );
      expect(result.model!.manifest!.data.schemas).toEqual([
        { name: 'Shop' },
        { name: 'x' },
      ]);
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'shop', name: 'Shop' },
        { id: 'x', name: 'x' },
      ]);
    });

    test('mysql: USE alone does not add a schema (decision 25)', () => {
      const result = run('USE x; USE y; CREATE TABLE t (id int);', my);
      expect(result.model!.manifest!.data.schemas).toEqual([{ name: 'y' }]);
      expect(result.model!.manifest!.data.areaGroups).toBeUndefined();
      expect(areasOf(result)).toEqual([area('all', '전체', ['t'])]);
    });

    test.each([
      [my, 'USE x; CREATE TABLE t (id int); USE z;'],
      [
        pg,
        'SET search_path TO x; CREATE TABLE t (id int); SET search_path TO z;',
      ],
    ])(
      '%s: a schema named after the last table is not listed',
      (dialect, text) => {
        const result = run(text, dialect);
        expect(result.model!.manifest!.data.schemas).toEqual([{ name: 'x' }]);
      },
    );

    test.each(both)(
      '%s: a schema whose tables were dropped or not read is not listed',
      (dialect) => {
        const result = run(
          'CREATE TABLE x.t (id int); DROP TABLE x.t; CREATE TABLE z.v (id int,); CREATE TABLE y.u (id int);',
          dialect,
        );
        expect(result.model!.manifest!.data.schemas).toEqual([{ name: 'y' }]);
      },
    );

    test.each(both)('%s: no schema at all has no schemas key', (dialect) => {
      const result = run(tables('a', 'b'), dialect);
      expect(result.model!.manifest!.data.schemas).toBeUndefined();
      expect(
        serializeModel(result.model!).find((f) => f.file === 'model.yaml')!
          .text,
      ).toBe(
        [
          'formatVersion: "0.1"',
          'id: imported',
          'name: imported',
          'targets:',
          `  - dbms: ${dialect}`,
          '',
        ].join('\n'),
      );
    });
  });

  describe('every entity in exactly one area', () => {
    test.each([
      [pg, true],
      [pg, false],
      [my, true],
      [my, false],
    ])('%s, subject areas %s: the golden DDL', (dialect, on) => {
      const result = run(golden(dialect), dialect, on);
      exactlyOne(result);
      expect(areasOf(result).map((a) => a.id)).toEqual(['all']);
    });

    // AC-09: the two variants of the synthetic schema (appendix E).
    const synthetic = new Map<string, string>();
    const syntheticText = (dialect: DdlImportDialect, schemas: 1 | 2) => {
      const key = `${dialect}${schemas}`;
      if (!synthetic.has(key)) {
        const schema = syntheticSchema(
          SYNTHETIC_SEED,
          SYNTHETIC_TABLES,
          schemas,
        );
        synthetic.set(key, syntheticDdl(schema, dialect));
      }
      return synthetic.get(key)!;
    };
    test.each([
      [pg, 1, true],
      [pg, 1, false],
      [pg, 2, true],
      [pg, 2, false],
      [my, 1, true],
      [my, 1, false],
      [my, 2, true],
      [my, 2, false],
    ] as const)(
      '%s, the synthetic schema of %i schema(s), subject areas %s',
      (dialect, schemas, on) => {
        const result = run(syntheticText(dialect, schemas), dialect, on);
        expect(result.issues).toEqual([]);
        expect(result.model!.entities).toHaveLength(363);
        exactlyOne(result);
        const ids = areasOf(result).map((a) => a.id);
        if (on) {
          expect(ids.length).toBeGreaterThan(1);
        } else {
          expect(ids).toEqual(['all']);
        }
        const groups = result.model!.manifest!.data.areaGroups;
        expect(groups?.map((g) => g.id)).toEqual(
          on && schemas === 2 ? ['app', 'ref'] : undefined,
        );
      },
    );
  });

  describe('prefixes (decision 28)', () => {
    const TB = [
      'TB_ORD_BASE',
      'TB_ORD_ITEM',
      'TB_ORD_HIST',
      'TB_CUST_BASE',
      'TB_CUST_ADDR',
      'TB_CUST_GRADE',
      'TB_CODE',
      'TB_LOG',
    ];

    test.each([
      [my, tables(...TB)],
      [pg, tables(...TB.map((t) => `"${t}"`))],
    ])('%s: the TB_ example of FR-09', (dialect, text) => {
      const result = run(text, dialect);
      expect(areasOf(result)).toEqual([
        area(
          'cust',
          'CUST',
          ['tb_cust_addr', 'tb_cust_base', 'tb_cust_grade'],
          {
            order: 1,
          },
        ),
        area('etc', '기타', ['tb_code', 'tb_log'], { order: 3 }),
        area('ord', 'ORD', ['tb_ord_base', 'tb_ord_hist', 'tb_ord_item'], {
          order: 2,
        }),
      ]);
      expect(result.model!.manifest!.data.areaGroups).toBeUndefined();
      expect(result.counts.subjectAreas).toBe(3);
      exactlyOne(result);
      expect(result.model!.layouts.map((l) => l.file)).toEqual([
        'layouts/cust.json',
        'layouts/etc.json',
        'layouts/ord.json',
      ]);
      expect(result.model!.layouts[1]!.data).toEqual({
        formatVersion: '0.1',
        subjectArea: 'etc',
        nodes: { tb_code: { x: 40, y: 40 }, tb_log: { x: 380, y: 40 } },
      });
    });

    test('mysql: prefixes of two tables each are one area all', () => {
      const result = run(tables('A_X', 'A_Y', 'B_X', 'B_Y'), my);
      expect(areasOf(result)).toEqual([
        area('all', '전체', ['a_x', 'a_y', 'b_x', 'b_y']),
      ]);
    });

    test('mysql: the skip repeats while all tables share the token', () => {
      const result = run(
        tables(
          'TB_A_ORD_1',
          'TB_A_ORD_2',
          'TB_A_ORD_3',
          'TB_A_CUST_1',
          'TB_A_CUST_2',
          'TB_A_CUST_3',
        ),
        my,
      );
      expect(areasOf(result).map((a) => [a.id, a.name, a.order])).toEqual([
        ['cust', 'CUST', 1],
        ['ord', 'ORD', 2],
      ]);
    });

    test('mysql: the skip stops at a table short of tokens', () => {
      const result = run(
        tables(
          'TB_A_ORD_1',
          'TB_A_ORD_2',
          'TB_A_ORD_3',
          'TB_A_X_1',
          'TB_A_X_2',
          'TB_A_X_3',
          'TB_A',
        ),
        my,
      );
      expect(areasOf(result)).toEqual([
        area(
          'a',
          'A',
          [
            'tb_a',
            'tb_a_ord_1',
            'tb_a_ord_2',
            'tb_a_ord_3',
            'tb_a_x_1',
            'tb_a_x_2',
            'tb_a_x_3',
          ],
          { order: 1 },
        ),
      ]);
    });

    test('mysql: empty pieces are not tokens', () => {
      const result = run(tables('`_x__a`', '`x_b`', '`x___c`', '`y`'), my);
      expect(areasOf(result).map((a) => [a.id, a.name, a.entities])).toEqual([
        ['etc', '기타', ['y']],
        ['x', 'x', ['x_a', 'x_b', 'x_c']],
      ]);
    });

    test('mysql: prefixes are compared folded; the name is the first table as written', () => {
      const result = run(tables('ord_b', 'ORD_A', 'Ord_c', 'x'), my);
      expect(areasOf(result)).toEqual([
        area('etc', '기타', ['x'], { order: 2 }),
        area('ord', 'ORD', ['ord_a', 'ord_b', 'ord_c'], { order: 1 }),
      ]);
    });

    test('mysql: order is by the folded prefix, not by the id', () => {
      const result = run(
        tables('z_1', 'z_2', 'z_3', '가_1', '가_2', '가_3'),
        my,
      );
      expect(areasOf(result).map((a) => [a.id, a.name, a.order])).toEqual([
        ['ga', '가', 2],
        ['z', 'z', 1],
      ]);
    });

    test('mysql: a prefix with an empty slug is the area area', () => {
      const result = run(tables('`#_a`', '`#_b`', '`#_c`', 'x'), my);
      expect(areasOf(result).map((a) => [a.id, a.name, a.order])).toEqual([
        ['area', '#', 1],
        ['etc', '기타', 2],
      ]);
    });

    test('mysql: a prefix etc and the others are etc and etc_2', () => {
      const result = run(tables('etc_a', 'etc_b', 'etc_c', 'x'), my);
      expect(areasOf(result)).toEqual([
        area('etc', 'etc', ['etc_a', 'etc_b', 'etc_c'], { order: 1 }),
        area('etc_2', '기타', ['x'], { order: 2 }),
      ]);
    });

    test('mysql: a prefix con is the area con_2 (decision 4)', () => {
      // With con_a, con_b and con_c alone, the skip would pass over `con`
      // (FR-09): the table x keeps the prefix.
      const result = run(tables('con_a', 'con_b', 'con_c', 'x'), my);
      expect(areasOf(result)).toEqual([
        area('con_2', 'con', ['con_a', 'con_b', 'con_c'], { order: 1 }),
        area('etc', '기타', ['x'], { order: 2 }),
      ]);
      expect(result.model!.layouts.map((l) => l.file)).toEqual([
        'layouts/con_2.json',
        'layouts/etc.json',
      ]);
      expect(result.model!.layouts[0]!.data.subjectArea).toBe('con_2');
    });

    test('postgresql: two units put the group id before the prefix and etc', () => {
      const result = run(
        tables('s.ord_1', 's.ord_2', 's.ord_3', 's.x', 't.y'),
        pg,
      );
      expect(areasOf(result)).toEqual([
        area('s_etc', '기타', ['x'], { group: 's', order: 2 }),
        area('s_ord', 'ord', ['ord_1', 'ord_2', 'ord_3'], {
          group: 's',
          order: 1,
        }),
        area('t', 't', ['y'], { group: 't' }),
      ]);
      exactlyOne(result);
    });

    test('postgresql: bases over 63 characters are cut, then _2', () => {
      const schema = 'a'.repeat(50);
      const x = `${'p'.repeat(12)}x`;
      const y = `${'p'.repeat(12)}y`;
      const result = run(
        tables(
          ...[1, 2, 3].flatMap((n) => [
            `${schema}.${x}_${n}`,
            `${schema}.${y}_${n}`,
          ]),
          'b.t',
        ),
        pg,
      );
      const cut = `${schema}_${'p'.repeat(12)}`;
      expect(cut).toHaveLength(63);
      // The model lists areas by id: `…pp_2` comes before `…ppp`.
      expect(areasOf(result).map((a) => [a.id, a.name])).toEqual([
        [`${cut.slice(0, 61)}_2`, y],
        [cut, x],
        ['b', 'b'],
      ]);
    });
  });

  describe('subjectAreas: false (decision 30)', () => {
    test.each(both)('%s: one area all, no areaGroups', (dialect) => {
      const result = run(
        tables('crm.TB_ORD_A', 'crm.TB_ORD_B', 'crm.TB_ORD_C', 'sales.x'),
        dialect,
        false,
      );
      const model = result.model!;
      expect(model.manifest!.data.areaGroups).toBeUndefined();
      expect(model.manifest!.data.schemas).toEqual([
        { name: 'crm' },
        { name: 'sales' },
      ]);
      expect(areasOf(result)).toEqual([
        area('all', '전체', ['tb_ord_a', 'tb_ord_b', 'tb_ord_c', 'x']),
      ]);
      expect(model.layouts.map((l) => l.file)).toEqual(['layouts/all.json']);
      expect(result.counts.subjectAreas).toBe(1);
    });
  });

  describe('layouts (decision 31)', () => {
    // a..g with 1, 3, 2, 7, 1, 1, 2 columns, written last to first.
    const widths: [string, number][] = [
      ['a', 1],
      ['b', 3],
      ['c', 2],
      ['d', 7],
      ['e', 1],
      ['f', 1],
      ['g', 2],
    ];
    const text = [...widths]
      .reverse()
      .map(
        ([name, n]) =>
          `CREATE TABLE ${name} (${Array.from({ length: n }, (_, k) => `c${k} int`).join(', ')});`,
      )
      .join('\n');

    test.each(both)(
      '%s: ceil(sqrt(n)) columns, rows as high as their largest box',
      (dialect) => {
        const result = run(text, dialect);
        expect(areasOf(result)).toEqual([
          area('all', '전체', ['a', 'b', 'c', 'd', 'e', 'f', 'g']),
        ]);
        expect(result.model!.layouts).toEqual([
          {
            file: 'layouts/all.json',
            data: {
              formatVersion: '0.1',
              subjectArea: 'all',
              nodes: {
                a: { x: 40, y: 40 },
                b: { x: 380, y: 40 },
                c: { x: 720, y: 40 },
                // 40 + ceil((32 + 24 × 3 + 60) / 20) × 20
                d: { x: 40, y: 220 },
                e: { x: 380, y: 220 },
                f: { x: 720, y: 220 },
                // 220 + (32 + 24 × 7 + 60)
                g: { x: 40, y: 480 },
              },
            },
          },
        ]);
      },
    );

    test.each(both)(
      '%s: a layout per area with its entities only',
      (dialect) => {
        const result = run(
          tables('s.ord_1', 's.ord_2', 's.ord_3', 's.x', 't.y'),
          dialect,
        );
        const model = result.model!;
        expect(
          model.layouts.map((l) => [
            l.file,
            l.data.subjectArea,
            Object.keys(l.data.nodes),
          ]),
        ).toEqual(
          model.subjectAreas.map((a) => [
            `layouts/${a.data.id}.json`,
            a.data.id,
            a.data.entities,
          ]),
        );
      },
    );
  });
});

describe('스키마와 주제영역: 단계 7 리뷰', () => {
  describe('살아남은 변이', () => {
    test('mysql: the skipped token is compared folded (#2)', () => {
      const result = run(
        tables('TB_A_1', 'TB_A_2', 'TB_A_3', 'tb_B_1', 'tb_B_2', 'tb_B_3'),
        my,
      );
      expect(areasOf(result)).toEqual([
        area('a', 'A', ['tb_a_1', 'tb_a_2', 'tb_a_3'], { order: 1 }),
        area('b', 'B', ['tb_b_1', 'tb_b_2', 'tb_b_3'], { order: 2 }),
      ]);
    });

    test('postgresql: a group id may be a Windows name, not being a file (#5)', () => {
      const result = run(
        'CREATE TABLE a (i int); CREATE TABLE con.b (i int);',
        pg,
      );
      expect(result.model!.manifest!.data.areaGroups).toEqual([
        { id: 'default', name: '스키마 없음' },
        { id: 'con', name: 'con' },
      ]);
      expect(areasOf(result).map((a) => [a.id, a.group])).toEqual([
        ['con_2', 'con'],
        ['default', 'default'],
      ]);
    });

    test('postgresql: a row is as tall as its own tallest box (#8)', () => {
      const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
      const text = names
        .map((n) =>
          n === 'a'
            ? `CREATE TABLE a (${Array.from({ length: 10 }, (_, k) => `c${k} int`).join(', ')});`
            : `CREATE TABLE ${n} (c int);`,
        )
        .join('\n');
      const result = run(text, pg);
      const nodes = result.model!.layouts[0]!.data.nodes;
      expect(names.map((n) => nodes[n]!.y)).toEqual([
        40, 40, 40, 380, 380, 380, 500, 500, 500,
      ]);
      expect(names.map((n) => nodes[n]!.x)).toEqual([
        40, 380, 720, 40, 380, 720, 40, 380, 720,
      ]);
    });

    test('postgresql: an area base cut to 63 drops its end _ (#14)', () => {
      const S = 'a'.repeat(62);
      const result = run(
        tables('x', `${S}.ord_a`, `${S}.ord_b`, `${S}.ord_c`, `${S}.z`),
        pg,
      );
      const ids = areasOf(result).map((a) => a.id);
      expect(ids).toEqual([`${S.slice(0, 61)}_2`, S, 'default']);
      expect(areasOf(result).map((a) => a.name)).toEqual([
        '기타',
        'ord',
        '스키마 없음',
      ]);
    });

    test('mysql: the areas of a unit are ordered by the folded prefix (#15)', () => {
      const result = run(tables('B_1', 'B_2', 'B_3', 'a_1', 'a_2', 'a_3'), my);
      expect(areasOf(result)).toEqual([
        area('a', 'a', ['a_1', 'a_2', 'a_3'], { order: 1 }),
        area('b', 'B', ['b_1', 'b_2', 'b_3'], { order: 2 }),
      ]);
    });

    test('postgresql: 2,501 tables in one area take 51 columns (#21)', () => {
      const names = Array.from({ length: 2501 }, (_, k) => `t${k}`);
      const result = run(tables(...names), pg);
      const sorted = [...names].sort();
      const nodes = result.model!.layouts[0]!.data.nodes;
      expect(nodes[sorted[50]!]).toEqual({ x: 40 + 340 * 50, y: 40 });
      expect(nodes[sorted[51]!]!.y).toBeGreaterThan(40);
    });
  });
});
