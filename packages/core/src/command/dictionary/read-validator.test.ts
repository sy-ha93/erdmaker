import { describe, expect, test } from 'vitest';
import type { Model } from '../../model/types.js';
import { entityItem, handModel } from '../../testing/editing.js';
import { Random } from '../../testing/generate.js';
import { validateModel } from '../../validate/index.js';
import { readEntity } from '../../validate/rules/read.js';
import { targetsOf } from './check.js';

/** Strings, numbers, null, arrays and objects, mixed (AC-10). */
function value(random: Random, strings: readonly string[]): unknown {
  switch (random.int(0, 9)) {
    case 0:
    case 1:
    case 6:
    case 7:
    case 8:
      return random.pick(strings);
    case 2:
      return random.int(-1, 3);
    case 3:
      return null;
    case 4:
      return [random.pick(strings)];
    case 5:
      return { value: random.pick(strings) };
    default:
      return undefined;
  }
}

function brokenAttribute(random: Random): unknown {
  if (random.chance(0.05)) return random.pick([3, null, 'x', []]);
  const out: Record<string, unknown> = {};
  const set = (key: string, strings: readonly string[]) => {
    const one = value(random, strings);
    if (one !== undefined) out[key] = one;
  };
  set('id', ['a', 'b']);
  set('name', ['이름', '']);
  set('scope', ['logical', 'physical', 'both', 'Logical']);
  set('domain', ['d', '']);
  set('term', ['t']);
  if (random.chance(0.4))
    out.type = random.pick([{ base: 'integer' }, 7, { base: 'x' }]);
  const rolenamed = random.pick([true, false, 'true', 1, undefined]);
  if (rolenamed !== undefined) out.rolenamed = rolenamed;
  if (random.chance(0.5)) {
    out.migratedFrom = random.pick([
      [{ relationship: 'r', attribute: 'x' }],
      [{ relationship: 'r' }],
      [null],
      3,
      [],
      [
        { relationship: 'r', attribute: 5 },
        { relationship: 'r', attribute: 'x' },
      ],
      'r',
    ]);
  }
  return out;
}

const SEEDS = Number(process.env.READ_SEEDS ?? 300);

describe('오류가 있는 사전: 검증기와 같은 읽기', () => {
  test('random broken entity data: the targets and the seven values are those of readEntity; a domain keeps the type unread', () => {
    let targets = 0;
    let left = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const random = new Random(seed);
      const entities: Model['entities'] = [];
      for (let e = 0, count = random.int(1, 3); e < count; e += 1) {
        const attributes: unknown[] = [];
        for (let a = 0, n = random.int(0, 5); a < n; a += 1) {
          attributes.push(brokenAttribute(random));
        }
        const data: Record<string, unknown> = { attributes };
        const id = value(random, ['e', 'f']);
        if (id !== undefined) data.id = id;
        if (random.chance(0.3))
          data.scope = random.pick(['logical', 'physical', 3]);
        if (random.chance(0.1)) data.attributes = random.pick([7, null, 'x']);
        entities.push({ file: `entities/e${e}.yaml`, data: data as never });
      }
      const model = handModel({ entities });
      const expected: unknown[] = [];
      for (const item of entities) {
        const entity = readEntity(item.file, item.data);
        if (entity === undefined) continue;
        for (const attribute of entity.attributes) {
          const migrated = attribute.migratedFrom.length > 0;
          if (migrated && !attribute.rolenamed) {
            left += 1;
            continue;
          }
          const scopes = ['both', 'logical', 'physical'];
          const own = (scope: string | undefined) =>
            scope !== undefined && scopes.includes(scope) ? scope : undefined;
          expected.push({
            file: item.file,
            entity: entity.id,
            id: attribute.id,
            index: attribute.index,
            name: attribute.name,
            term: attribute.term,
            domain: attribute.domain,
            scope: own(attribute.scope) ?? own(entity.scope) ?? 'both',
            rolenamed: attribute.rolenamed,
            migrated,
          });
        }
      }
      const got: unknown[] = [];
      for (const target of targetsOf(model)) {
        got.push({
          file: target.file,
          entity: target.entity,
          id: target.id,
          index: target.index,
          name: target.name,
          term: target.term,
          domain: target.domain,
          scope: target.scope,
          rolenamed: target.rolenamed,
          migrated: target.migrated,
        });
        // With a domain the type is not read (FR-03: the domain wins).
        if (target.domain !== undefined) expect(target.held).toBe('domain');
        else expect(['type', 'none']).toContain(target.held);
      }
      expect({ seed, got }).toEqual({ seed, got: expected });
      targets += got.length;
    }
    expect(targets).toBeGreaterThan(SEEDS / 3);
    expect(left).toBeGreaterThan(0);
  });

  test('random attributes that keep the schema: the R02 of the validator are where the term, the domain and the sources are read', () => {
    let terms = 0;
    let domains = 0;
    let migrated = 0;
    for (let seed = 1; seed <= SEEDS; seed += 1) {
      const random = new Random(seed);
      const attributes: Record<string, unknown>[] = [];
      for (let a = 0, n = random.int(1, 5); a < n; a += 1) {
        const attribute: Record<string, unknown> = {
          id: `a${a}`,
          name: `이름${a}`,
        };
        if (random.chance(0.5)) attribute.term = random.pick(['t', 'u']);
        const typed = random.next();
        if (typed < 0.5) attribute.domain = random.pick(['d', 'e']);
        else if (typed < 0.75) attribute.type = { base: 'integer' };
        if (random.chance(0.4)) {
          attribute.migratedFrom = [{ relationship: 'r', attribute: 'x' }];
          if (random.chance(0.5)) attribute.rolenamed = true;
        }
        attributes.push(attribute);
      }
      const model = handModel({
        entities: [entityItem('e', { attributes: attributes as never })],
      });
      const r02 = new Set<string>();
      for (const issue of validateModel(model)) {
        if (issue.rule !== 'R02') continue;
        const at = /^\/attributes\/(\d+)\/(term|domain|migratedFrom)/.exec(
          issue.path,
        );
        if (at) r02.add(`${at[1]} ${at[2]}`);
      }
      const read = new Map<
        number,
        { term: boolean; domain: boolean; migrated: boolean }
      >();
      for (const target of targetsOf(model)) {
        read.set(target.index, {
          term: target.term !== undefined,
          domain: target.domain !== undefined,
          migrated: target.migrated,
        });
      }
      attributes.forEach((attribute, index) => {
        const sourced = r02.has(`${index} migratedFrom`);
        const one = read.get(index);
        if (one === undefined) {
          // Left out: read as migrated and not a rolename.
          expect({ seed, index, sourced }).toEqual({
            seed,
            index,
            sourced: true,
          });
          expect(attribute.rolenamed).toBeUndefined();
          migrated += 1;
          return;
        }
        expect({ seed, index, ...one }).toEqual({
          seed,
          index,
          term: r02.has(`${index} term`),
          domain: r02.has(`${index} domain`),
          migrated: sourced,
        });
        if (one.term) terms += 1;
        if (one.domain) domains += 1;
      });
    }
    expect(terms).toBeGreaterThan(0);
    expect(domains).toBeGreaterThan(0);
    expect(migrated).toBeGreaterThan(0);
  });
});
