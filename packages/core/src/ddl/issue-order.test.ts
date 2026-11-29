import { describe, expect, test } from 'vitest';
import type { Position } from '../model/types.js';
import { validateModel } from '../validate/index.js';
import { column, ddlModel, table, typed } from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import { compareDdlIssues } from './issues.js';
import { cite } from './text.js';
import type { DdlIssue } from './types.js';

const issue = (extra: Partial<DdlIssue>): DdlIssue => ({
  code: 'no-type',
  severity: 'error',
  file: 'f',
  path: '',
  message: 'm',
  ...extra,
});

const integer = { base: 'integer' } as const;

describe('문제와 드문 모양: 순서와 자리', () => {
  test('the order of FR-01: file, no position first, line, column, path, code, message', () => {
    const sorted = [
      issue({ file: 'a' }),
      issue({ file: 'b', path: '/z' }),
      issue({ file: 'b', line: 1, column: 9, path: '' }),
      issue({ file: 'b', line: 2, column: 1 }),
      issue({ file: 'b', line: 2, column: 3, path: '/attributes/1' }),
      issue({ file: 'b', line: 2, column: 3, path: '/attributes/10' }),
      issue({ file: 'b', line: 2, column: 3, path: '/attributes/2' }),
      issue({
        file: 'b',
        line: 2,
        column: 3,
        path: '/attributes/2',
        code: 'unsupported-type',
      }),
      issue({
        file: 'b',
        line: 2,
        column: 3,
        path: '/attributes/2',
        code: 'unsupported-type',
        message: 'n',
      }),
      issue({
        file: 'b',
        line: 2,
        column: 3,
        path: '/attributes/2',
        code: 'unsupported-type',
        message: 'É',
      }),
    ];
    for (const order of [sorted, [...sorted].reverse()]) {
      expect([...order].sort(compareDdlIssues)).toEqual(sorted);
    }
    expect(compareDdlIssues(issue({}), issue({}))).toBe(0);
  });

  test('the path breaks a tie that the message would not: two issues of one entity', () => {
    const model = ddlModel({
      entities: [
        table(
          't',
          [
            column('b', { type: integer, physical: {} }),
            column('a', { type: integer, physical: {} }),
          ],
          { physical: {} },
        ),
      ],
    });
    expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
      {
        code: 'physical-name-missing',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '',
        message: 'entity "t": no physical name; exported as "t"',
      },
      {
        code: 'physical-name-missing',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '/attributes/0',
        message:
          'attribute "b" of entity "t": no physical name; exported as "b"',
      },
      {
        code: 'physical-name-missing',
        severity: 'warning',
        file: 'entities/t.yaml',
        path: '/attributes/1',
        message:
          'attribute "a" of entity "t": no physical name; exported as "a"',
      },
    ]);
  });

  test('positions give the line and column of the path, a whole file is 1:1, and an unknown path has none', () => {
    const model = ddlModel({
      entities: [
        table(
          't',
          [
            column('a', { type: integer, physical: {} }),
            column('b', { physical: {} }),
          ],
          {
            physical: {},
          },
        ),
        table('u', [column('c', { physical: {} })]),
      ],
    });
    const positions = new Map([
      [
        'entities/t.yaml',
        new Map<string, Position>([
          ['/attributes/0', { line: 4, column: 5 }],
          ['/attributes/1', { line: 9, column: 5 }],
        ]),
      ],
    ]);
    const issues = exportDdl(model, ddlDialects.mysql, positions).issues;
    expect(
      issues.map(({ file, path, line, column, code }) => ({
        file,
        path,
        line,
        column,
        code,
      })),
    ).toEqual([
      {
        file: 'entities/t.yaml',
        path: '',
        line: 1,
        column: 1,
        code: 'physical-name-missing',
      },
      {
        file: 'entities/t.yaml',
        path: '/attributes/0',
        line: 4,
        column: 5,
        code: 'physical-name-missing',
      },
      {
        file: 'entities/t.yaml',
        path: '/attributes/1',
        line: 9,
        column: 5,
        code: 'no-type',
      },
      {
        file: 'entities/t.yaml',
        path: '/attributes/1',
        line: 9,
        column: 5,
        code: 'physical-name-missing',
      },
      {
        file: 'entities/u.yaml',
        path: '/attributes/0',
        line: undefined,
        column: undefined,
        code: 'no-type',
      },
      {
        file: 'entities/u.yaml',
        path: '/attributes/0',
        line: undefined,
        column: undefined,
        code: 'physical-name-missing',
      },
    ]);
    expect(Object.keys(issues[4]!)).not.toContain('line');
  });

  test('invalid-model: no model.yaml, and the number of validation errors', () => {
    const none = ddlModel({ dir: 'a/b', noManifest: true });
    expect(exportDdl(none, ddlDialects.postgresql)).toEqual({
      text: '',
      issues: [
        {
          code: 'invalid-model',
          severity: 'error',
          file: 'a/b/model.yaml',
          path: '',
          message: 'the model has no model.yaml; DDL is not exported',
        },
      ],
      counts: {
        tables: 0,
        columns: 0,
        primaryKeys: 0,
        uniqueKeys: 0,
        indexes: 0,
        foreignKeys: 0,
      },
    });
    const broken = ddlModel({
      dir: 'a',
      entities: [
        table('t', [typed('c', integer)]),
        table('t', [typed('c', integer)]),
        table('u', [typed('c', integer, { domain: 'nope' } as never)]),
      ],
    });
    const errors = validateModel(broken).filter(
      (one) => one.severity === 'error',
    ).length;
    expect(errors).toBeGreaterThan(1);
    const positions = new Map([['a/model.yaml', new Map<string, Position>()]]);
    expect(exportDdl(broken, ddlDialects.mysql, positions)).toEqual({
      text: '',
      issues: [
        {
          code: 'invalid-model',
          severity: 'error',
          file: 'a/model.yaml',
          path: '',
          line: 1,
          column: 1,
          message: `the model has ${errors} validation error(s); DDL is not exported`,
        },
      ],
      counts: {
        tables: 0,
        columns: 0,
        primaryKeys: 0,
        uniqueKeys: 0,
        indexes: 0,
        foreignKeys: 0,
      },
    });
  });

  test('a quotation keeps 50 code points and cuts the 51st with …, never inside a surrogate pair', () => {
    const fifty = 'a'.repeat(50);
    expect(cite(fifty)).toBe(fifty);
    expect(cite(`${fifty}b`)).toBe(`${fifty}…`);
    const faces = '😀'.repeat(50);
    expect(cite(faces)).toBe(faces);
    expect(cite(`${faces}😀`)).toBe(`${faces}…`);
    expect(cite(`${'a'.repeat(49)}😀😀`)).toBe(`${'a'.repeat(49)}😀…`);
    expect(cite(`${'a'.repeat(49)}\ud800b`)).toBe(`${'a'.repeat(49)}\ud800…`);
    expect(cite('')).toBe('');
  });

  test('the names in a message are quoted that way', () => {
    const id = 'e'.repeat(51);
    const model = ddlModel({
      entities: [table(id, [typed('c', integer)], { physical: {} })],
    });
    expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
      {
        code: 'physical-name-missing',
        severity: 'warning',
        file: `entities/${id}.yaml`,
        path: '',
        message: `entity "${'e'.repeat(50)}…": no physical name; exported as "${'e'.repeat(50)}…"`,
      },
    ]);
  });
});
