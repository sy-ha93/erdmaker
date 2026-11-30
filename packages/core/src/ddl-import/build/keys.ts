import type { KeyData } from '../../model/types.js';
import type { KeyDef } from '../column.js';
import { giveNamedIds, IdNamespace, type Named } from '../ids.js';
import { quote } from '../issues.js';
import { labelOf, type Column, type Table } from '../tables.js';
import type { DdlImportIssueCode } from '../types.js';

type Warn = (code: DdlImportIssueCode, at: number, message: string) => void;

/** A key that is imported (FR-07): written, or the one mysql's `SERIAL` holds. */
export interface ImportedKey {
  kind: KeyDef['kind'];
  name?: string;
  columns: Column[];
  /** As written; none for the key of `SERIAL` (step 3). */
  written?: KeyDef;
}

const UNNAMED: Record<KeyDef['kind'], string> = {
  primary: 'a primary key',
  alternate: 'a unique key',
  inversion: 'an index',
};

/** `<키>` of FR-10. */
const keyLabel = (key: KeyDef, table: Table): string =>
  `${key.name === undefined ? UNNAMED[key.kind] : `key ${quote(key.name)}`} of table ${quote(labelOf(table))}`;

/**
 * Step 2 of FR-01 for one table: each written key, in the order of the
 * input, is imported or dropped for the first of FR-07's six reasons, with
 * one issue. The columns are those of the table at the end of the text.
 */
export function resolveKeys(
  table: Table,
  find: (name: string) => Column | undefined,
  warn: Warn,
): ImportedKey[] {
  const imported: ImportedKey[] = [];
  let primary = false;
  for (const key of table.keys) {
    const at = key.first.start;
    const label = keyLabel(key, table);
    const skip = (reason: string) =>
      warn('index-skipped', at, `${label}: not imported: ${reason}`);
    if (key.fulltext !== undefined) {
      skip(`it is a ${key.fulltext} index`);
      continue;
    }
    const odd = key.elements.find((e) => e.expression || e.prefix);
    if (odd) {
      skip(odd.expression ? 'it has an expression' : 'it has a prefix length');
      continue;
    }
    if (key.where) {
      skip('it has a WHERE clause');
      continue;
    }
    const columns: Column[] = [];
    let missing: string | undefined;
    for (const element of key.elements) {
      const column = find(element.name!.value);
      if (!column) {
        missing = element.name!.value;
        break;
      }
      columns.push(column);
    }
    if (missing !== undefined) {
      warn(
        'unknown-column',
        at,
        `${label}: table ${quote(labelOf(table))} has no column ${quote(missing)}`,
      );
      continue;
    }
    if (new Set(columns).size !== columns.length) {
      skip('it lists a column twice');
      continue;
    }
    if (key.kind === 'primary') {
      if (primary) {
        warn(
          'duplicate-primary-key',
          at,
          `table ${quote(labelOf(table))} already has a primary key; this one is not imported`,
        );
        continue;
      }
      primary = true;
    }
    const out: ImportedKey = { kind: key.kind, columns, written: key };
    if (key.name !== undefined) out.name = key.name;
    imported.push(out);
  }
  return imported;
}

/**
 * Step 3 of FR-01, the key half (decision 44): for each column whose last
 * definition was mysql's `SERIAL`, in column order, an `alternate` key of
 * that column alone, unless an imported primary or alternate key is that
 * column alone. Its name is the column's, unless an imported key has that
 * name (`fold` makes names compare as FR-03 does). Silent.
 */
export function addSerialKeys(
  table: Table,
  imported: ImportedKey[],
  serial: (column: Column) => boolean,
  fold: (name: string) => string,
): void {
  // FR-15 (D-06, stage 5 review): one walk of the keys, then sets.
  const held = new Set<Column>();
  const names = new Set<string>();
  for (const key of imported) {
    if (key.kind !== 'inversion' && key.columns.length === 1) {
      held.add(key.columns[0]!);
    }
    if (key.name !== undefined) names.add(fold(key.name));
  }
  for (const column of table.columns) {
    if (!serial(column) || held.has(column)) continue;
    const key: ImportedKey = { kind: 'alternate', columns: [column] };
    const name = fold(column.name);
    if (!names.has(name)) {
      key.name = column.name;
      names.add(name);
    }
    held.add(column);
    imported.push(key);
  }
}

/**
 * Step 7 of FR-01, after the keys dropped there: one `option-ignored` per
 * (key, option) of each key left, at its first token.
 */
export function warnKeyOptions(
  table: Table,
  imported: readonly ImportedKey[],
  warn: Warn,
): void {
  for (const { written } of imported) {
    if (!written) continue;
    const options = new Set([
      ...written.elements.flatMap((element) => element.options),
      ...written.options,
    ]);
    for (const option of options) {
      warn(
        'option-ignored',
        written.first.start,
        `${keyLabel(written, table)}: ${option} is not imported`,
      );
    }
  }
}

const KIND_ORDER: Record<KeyDef['kind'], number> = {
  primary: 0,
  alternate: 1,
  inversion: 2,
};

const UNNAMED_BASE: Record<KeyDef['kind'], string> = {
  primary: 'pk',
  alternate: 'ak',
  inversion: 'ie',
};

/**
 * Step 8 of FR-01 for the keys of one table: the list in FR-07's order
 * (primary, alternates, inversions; the input's order in each), the ids of
 * the three groups in the table's own namespace (keys are not files:
 * decision 4), and the attributes as ids. `given` gets the id of each key
 * (for `parentKey`).
 */
export function buildKeys(
  table: Table,
  imported: readonly ImportedKey[],
  attributeId: (column: Column) => string,
  given?: Map<ImportedKey, string>,
): KeyData[] {
  // `imported` is in the order written (the keys of SERIAL after the written ones).
  const sorted = imported
    .map((key, k) => ({ key, k }))
    .sort(
      (a, b) => KIND_ORDER[a.key.kind] - KIND_ORDER[b.key.kind] || a.k - b.k,
    );
  const keys = sorted.map(({ key }) => key);
  const ids = giveNamedIds(
    sorted.map(({ key, k }) => {
      const named: Named = {
        table: table.name,
        unnamed: UNNAMED_BASE[key.kind],
        empty: 'key',
        order: k,
      };
      if (key.name !== undefined) named.name = key.name;
      return named;
    }),
    new IdNamespace(false),
  );
  return keys.map((key, k): KeyData => {
    const { id, physicalName } = ids[k]!;
    given?.set(key, id);
    const data: KeyData = {
      id,
      kind: key.kind,
      attributes: key.columns.map(attributeId),
    };
    if (physicalName !== undefined) data.physical = { name: physicalName };
    return data;
  });
}
