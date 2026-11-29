import type { DdlDialect } from '../types.js';
import { mysql } from './mysql.js';
import { postgresql } from './postgresql.js';

/** A dialect frozen with its limits and name groups, so no caller changes the built-in one. */
function frozen(dialect: DdlDialect): DdlDialect {
  for (const group of dialect.nameGroups) {
    Object.freeze(group.kinds);
    Object.freeze(group);
  }
  Object.freeze(dialect.nameGroups);
  Object.freeze(dialect.identifierLimit);
  if (dialect.commentLimit !== undefined) Object.freeze(dialect.commentLimit);
  return Object.freeze(dialect);
}

/** The built-in dialects (F06 FR-01), frozen all the way down. */
export const ddlDialects: {
  readonly mysql: DdlDialect;
  readonly postgresql: DdlDialect;
} = Object.freeze({ mysql: frozen(mysql), postgresql: frozen(postgresql) });
