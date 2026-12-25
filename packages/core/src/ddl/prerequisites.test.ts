import { describe, expect, test } from 'vitest';
import { importDdl } from '../ddl-import/import.js';
import { ddlDialects } from './dialects/index.js';
import { ddlPrerequisites } from './prerequisites.js';

const of = (sql: string, dialect: 'mysql' | 'postgresql') => {
  const { model } = importDdl(sql, dialect, { modelId: 'm', modelName: 'm' });
  return ddlPrerequisites(model!, ddlDialects[dialect]);
};

describe('what the DDL needs in the database', () => {
  test('schemas and user-defined types of PostgreSQL; not public, not its own types', () => {
    expect(
      of(
        `CREATE TABLE public.a (id bigint PRIMARY KEY, s public.order_status, n inet, t text[], p numeric(3,1), b bit varying(3), w "My Type");
         CREATE TABLE billing.b (id int PRIMARY KEY, k interval day to second);`,
        'postgresql',
      ),
    ).toEqual({
      schemas: ['billing'],
      types: ['"My Type"', 'public.order_status'],
      sql: 'CREATE SCHEMA IF NOT EXISTS "billing";\n',
    });
  });

  test('MySQL: the schemas only', () => {
    expect(
      of("CREATE TABLE `s`.`a` (`id` int, `e` enum('x','y'))", 'mysql'),
    ).toEqual({
      schemas: ['s'],
      types: [],
      sql: 'CREATE SCHEMA IF NOT EXISTS `s`;\n',
    });
  });

  test('nothing to make', () => {
    expect(of('CREATE TABLE a (id int)', 'postgresql')).toEqual({
      schemas: [],
      types: [],
      sql: '',
    });
  });
});
