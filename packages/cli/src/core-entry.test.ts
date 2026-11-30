import {
  checkNaming,
  checkNamingProject,
  type Command,
  type CommandResult,
  commandSchemas,
  createEditor,
  createMemoryFileSystem,
  type DdlColumn,
  type DdlDialect,
  ddlDialects,
  type DdlExport,
  type DdlForeignKey,
  type DdlImport,
  type DdlImportDialect,
  type DdlImportIssue,
  type DdlImportIssueCode,
  type DdlImportOptions,
  type DdlIssue,
  type DdlIssueCode,
  type DdlKey,
  type DdlNameKind,
  type DdlProjectResult,
  type DdlTable,
  type DdlTypeMapping,
  type Decomposition,
  decomposeTerm,
  exportDdl,
  exportDdlProject,
  type Editor,
  findModels,
  importDdl,
  listReservedFiles,
  loadModel,
  type Naming,
  namingFor,
  type NamingProjectResult,
  type NamingReport,
  type NamingViolation,
  type ReadonlyModel,
  type RejectionCode,
  type ResolvedType,
  resolveType,
  type RolenameNeed,
  rolenameNeeds,
  serializeModel,
  slugify,
  validateModel,
  validateProject,
  writeChanges,
  writeModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';

/** Whether `value` and everything in it is frozen. */
function deeplyFrozen(value: unknown): boolean {
  const stack = [value];
  while (stack.length > 0) {
    const next = stack.pop();
    if (typeof next !== 'object' || next === null) continue;
    if (!Object.isFrozen(next)) return false;
    for (const child of Object.values(next)) stack.push(child);
  }
  return true;
}

describe('명령 직렬화: 공개 이름', () => {
  test('the built @erdmaker/core gives the four values of FR-01 and keeps those of F02', async () => {
    for (const value of [createEditor, writeChanges, listReservedFiles]) {
      expect(typeof value).toBe('function');
    }
    expect(deeplyFrozen(commandSchemas)).toBe(true);
    expect(Object.keys(commandSchemas)).toHaveLength(35);
    for (const value of [
      createMemoryFileSystem,
      findModels,
      loadModel,
      serializeModel,
      validateModel,
      validateProject,
      writeModel,
    ]) {
      expect(typeof value).toBe('function');
    }

    const fs = createMemoryFileSystem({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
    });
    const model: ReadonlyModel = (await loadModel(fs, '')).model;
    const editor: Editor = createEditor(model);
    const command: Command = { type: 'entity.create', name: '배송' };
    const result: CommandResult = editor.execute(command);
    expect(result).toMatchObject({ ok: true, id: 'baesong' });
    const refused: CommandResult = editor.undo();
    const code: RejectionCode | undefined = refused.ok
      ? undefined
      : refused.code;
    expect(code).toBeUndefined();
    expect(editor.undo()).toMatchObject({ ok: false, code: 'nothing-to-undo' });
  });

  test('the built @erdmaker/core gives rolenameNeeds and RolenameNeed (F04 FR-11)', async () => {
    expect(typeof rolenameNeeds).toBe('function');
    const fs = createMemoryFileSystem({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
      'entities/p.yaml':
        'id: p\nname: P\nattributes:\n  - id: id\n    name: ID\nkeys:\n  - id: pk\n    kind: primary\n    attributes: [id]\n',
      'entities/c.yaml':
        'id: c\nname: C\nattributes:\n  - id: cid\n    name: ID\n',
    });
    const model: ReadonlyModel = (await loadModel(fs, '')).model;
    const needs: RolenameNeed[] = rolenameNeeds(model, {
      parent: 'p',
      child: 'c',
      kind: 'non-identifying',
    });
    expect(needs).toEqual([
      {
        attribute: 'id',
        needed: true,
        reason: 'name-clash',
        suggestion: { name: 'P ID' },
      },
    ]);
  });

  test('the built @erdmaker/core gives decomposeTerm, namingFor and resolveType with their types (F05 FR-12)', async () => {
    for (const value of [decomposeTerm, namingFor, resolveType]) {
      expect(typeof value).toBe('function');
    }
    const fs = createMemoryFileSystem({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
      'dictionary/standard.yaml':
        'words:\n  - id: cust\n    name: 고객\n    abbreviation: CUST\n  - id: "no"\n    name: 번호\n    abbreviation: "NO"\ndomains:\n  - id: number\n    name: 번호\n    type:\n      base: integer\n',
    });
    const model: ReadonlyModel = (await loadModel(fs, '')).model;
    const decomposition: Decomposition = decomposeTerm(model, '고객번호');
    expect(decomposition).toEqual({
      status: 'matched',
      candidates: [{ words: ['cust', 'no'], physicalName: 'CUST_NO' }],
      truncated: false,
      unmatched: [],
    });
    const naming: Naming = namingFor(model, { name: '고객 번호' });
    expect(naming.status).toBe('words');
    const type: ResolvedType = resolveType(
      model,
      { domain: 'number' },
      'mysql',
    );
    expect(type).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
  });

  test('the built @erdmaker/core gives checkNaming with NamingReport and NamingViolation (F05 FR-12)', async () => {
    expect(typeof checkNaming).toBe('function');
    const fs = createMemoryFileSystem({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
      'dictionary/standard.yaml':
        'words:\n  - id: cust\n    name: 고객\n    abbreviation: CUST\n',
      'entities/c.yaml':
        'id: c\nname: C\nattributes:\n  - id: cust\n    name: 고객\n    physical:\n      name: CUSTOMER\n',
    });
    const loaded = await loadModel(fs, '');
    const report: NamingReport = checkNaming(loaded.model, loaded.positions);
    expect(report).toMatchObject({
      checked: 1,
      compliant: 0,
      unassessable: 0,
      rate: 0,
    });
    const violation: NamingViolation = report.violations[0]!;
    expect(violation).toEqual({
      kind: 'abbreviation',
      severity: 'warning',
      file: 'entities/c.yaml',
      path: '/attributes/0/physical/name',
      line: 7,
      column: 7,
      message:
        'attribute "cust": physical name "CUSTOMER" is not the standard: "CUST"',
      entity: 'c',
      attribute: 'cust',
      expected: { physicalNames: ['CUST'], morePhysicalNames: 0 },
    });
  });

  test('the built @erdmaker/core gives checkNamingProject with NamingProjectResult (F05 FR-08, FR-12)', async () => {
    expect(typeof checkNamingProject).toBe('function');
    const fs = createMemoryFileSystem({
      'a/model.yaml': 'formatVersion: "0.1"\nid: a\nname: A\n',
      'b/model.yaml': 'formatVersion: "0.1"\nid: b\nname: B\n',
      'b/entities/c.yaml': 'id: c\nname: C\nattributes: 3\n',
    });
    const result: NamingProjectResult = await checkNamingProject(fs, '');
    expect(result.issues).toEqual([]);
    expect(result.models.map((model) => model.dir)).toEqual(['a', 'b']);
    expect(result.models[0]!.naming).toEqual({
      checked: 0,
      compliant: 0,
      unassessable: 0,
      rate: null,
      violations: [],
    });
    expect('naming' in result.models[1]!).toBe(false);
  });

  test('the built @erdmaker/core gives exportDdl, exportDdlProject and ddlDialects with their types (F06 FR-15)', async () => {
    for (const value of [exportDdl, exportDdlProject]) {
      expect(typeof value).toBe('function');
    }
    expect(Object.keys(ddlDialects)).toEqual(['mysql', 'postgresql']);
    expect(deeplyFrozen(ddlDialects)).toBe(true);
    const dialect: DdlDialect = ddlDialects.postgresql;
    expect(dialect.id).toBe('postgresql');
    const kinds: readonly DdlNameKind[] = dialect.nameGroups[0]!.kinds;
    expect(kinds).toContain('table');
    const mapping: DdlTypeMapping = dialect.mapType({ base: 'integer' });
    expect(mapping).toEqual({ text: 'integer' });
    const column: DdlColumn = {
      name: 'C',
      type: 'integer',
      notNull: true,
      comment: 'c',
    };
    const key: DdlKey = { name: 'T_pk', columns: ['C'] };
    const table: DdlTable = {
      name: 'T',
      comment: 't',
      columns: [column],
      primaryKey: key,
      uniqueKeys: [],
      indexes: [],
    };
    expect(dialect.createTable(table)[0]).toBe(
      'CREATE TABLE "T" (\n  "C" integer NOT NULL,\n  CONSTRAINT "T_pk" PRIMARY KEY ("C")\n)',
    );
    const foreignKey: DdlForeignKey = {
      table: { name: 'T' },
      name: 'T_r',
      columns: ['C'],
      references: { name: 'P' },
      referencedColumns: ['C'],
    };
    expect(dialect.addForeignKey(foreignKey)).toEqual([
      'ALTER TABLE "T"\n  ADD CONSTRAINT "T_r" FOREIGN KEY ("C")\n  REFERENCES "P" ("C")',
    ]);

    const fs = createMemoryFileSystem({
      'a/model.yaml': 'formatVersion: "0.1"\nid: a\nname: A\n',
      'b/model.yaml': 'formatVersion: "0.1"\nid: b\nname: B\n',
      'b/entities/c.yaml': 'id: c\nname: C\nattributes: 3\n',
      'c/model.yaml': 'formatVersion: "0.1"\nid: c\nname: C\n',
      'c/entities/e.yaml':
        'id: e\nname: E\nphysical:\n  name: E\nattributes:\n  - id: a\n    name: A\n    physical:\n      name: A\n',
    });
    const exported: DdlExport = exportDdl(
      (await loadModel(fs, 'a')).model,
      ddlDialects.mysql,
    );
    expect(exported).toEqual({
      text: '-- erdmaker DDL export\n-- model: a\n-- dialect: mysql\n',
      issues: [],
      counts: {
        tables: 0,
        columns: 0,
        primaryKeys: 0,
        uniqueKeys: 0,
        indexes: 0,
        foreignKeys: 0,
      },
    });
    const result: DdlProjectResult = await exportDdlProject(
      fs,
      '',
      ddlDialects.mysql,
    );
    expect(result.models.map((model) => model.dir)).toEqual(['a', 'b', 'c']);
    expect(result.models[0]!.ddl).toEqual(exported);
    expect('ddl' in result.models[1]!).toBe(false);
    const issues: DdlIssue[] = result.models[2]!.ddl!.issues;
    const code: DdlIssueCode | undefined = issues[0]?.code;
    expect(code).toBe('no-type');
    expect(issues).toEqual([
      {
        code: 'no-type',
        severity: 'error',
        file: 'c/entities/e.yaml',
        path: '/attributes/0',
        line: 6,
        column: 5,
        message:
          'attribute "a" of entity "e": no type; give it a domain or a type',
      },
    ]);
    expect(result.models[2]!.ddl!.text).toBe('');
  });

  test('the built @erdmaker/core gives importDdl with its five types, and slugify (F07 FR-01, FR-13)', () => {
    expect(typeof importDdl).toBe('function');
    const dialect: DdlImportDialect = 'postgresql';
    const options: DdlImportOptions = { modelId: 'm', modelName: 'M' };
    const result: DdlImport = importDdl(
      'CREATE TABLE t (id int PRIMARY KEY);\nhello;\n',
      dialect,
      options,
    );
    expect(result.model?.manifest?.data).toMatchObject({ id: 'm', name: 'M' });
    expect(result.counts.entities).toBe(1);
    const issue: DdlImportIssue | undefined = result.issues[0];
    const code: DdlImportIssueCode | undefined = issue?.code;
    expect(code).toBe('unparsed-statement');
    expect(result.issues).toEqual([
      {
        code: 'unparsed-statement',
        severity: 'warning',
        line: 2,
        column: 1,
        message: 'statement: not a statement the import reads',
      },
    ]);
    expect(() => importDdl('', 'oracle' as DdlImportDialect)).toThrow(
      new TypeError('Cannot import: unknown dialect'),
    );
    expect(typeof slugify).toBe('function');
    expect(slugify('My Shop')).toBe('my_shop');
    expect(slugify('--')).toBe('');
  });
});
