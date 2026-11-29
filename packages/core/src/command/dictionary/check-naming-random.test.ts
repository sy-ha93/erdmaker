import { describe, expect, test } from 'vitest';
import type { Model } from '../../model/types.js';
import { dictionaryItem } from '../../testing/dictionary-models.js';
import { entityItem, handModel } from '../../testing/editing.js';
import { Random } from '../../testing/generate.js';
import { oracleJudge, oracleTermChecks } from '../../testing/naming-oracle.js';
import { checkNaming, namingFor } from './naming.js';
import type { NamingReport } from './types.js';

/**
 * Small dictionaries and attributes of AC-09 (plan 4.3): at most 8 words
 * (at most two of one name, some without an abbreviation, some
 * abbreviations with `_`), at most 4 terms (names shared, some without a
 * physical name or a domain, some with words), in two dictionary files;
 * attributes with names of at most 6 code points, a term that fits, one
 * whose name differs, one that does not exist or none, the three scopes,
 * rolenames and migrated ones, with and without a physical name and a domain.
 */
const LETTERS = ['가', '나', '다'];
const DOMAINS = ['d1', 'd2', 'd3'];

function text(random: Random, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += random.pick(LETTERS);
  return out;
}

const pointsOf = (value: string): number => [...value].length;

function randomModel(random: Random): Model {
  const words: { id: string; name: string; abbreviation?: string }[] = [];
  const perName = new Map<string, number>();
  for (let i = 0, count = random.int(0, 8); i < count; i += 1) {
    const name = text(random, random.int(1, 2));
    if ((perName.get(name) ?? 0) >= 2) continue;
    perName.set(name, (perName.get(name) ?? 0) + 1);
    const word: { id: string; name: string; abbreviation?: string } = {
      id: `w${i}`,
      name,
    };
    const roll = random.next();
    if (roll < 0.15) word.abbreviation = random.pick(['A_', '_B', 'A_B']);
    else if (roll < 0.8)
      word.abbreviation = random.pick(['A', 'B', 'AB', `W${i}`]);
    words.push(word);
  }
  // Names made of word names, so decompositions exist.
  const composed = (): string => {
    if (words.length === 0 || random.chance(0.25)) {
      return text(random, random.int(1, 4));
    }
    let name = '';
    const target = random.int(1, 5);
    while (pointsOf(name) < target) {
      const next = random.chance(0.9)
        ? random.pick(words).name
        : random.pick(LETTERS);
      if (pointsOf(name) + pointsOf(next) > 6) break;
      name += next;
    }
    return name === '' ? random.pick(LETTERS) : name;
  };
  const terms: Record<string, unknown>[] = [];
  for (let i = 0, count = random.int(0, 4); i < count; i += 1) {
    const term: Record<string, unknown> = {
      id: `t${i}`,
      name:
        i > 0 && random.chance(0.35)
          ? (terms[i - 1]!.name as string)
          : composed(),
    };
    if (random.chance(0.6))
      term.physicalName = random.pick(['A', 'B', 'A_B', 'P']);
    if (random.chance(0.3) && words.length > 0) {
      const list: string[] = [];
      for (let k = 0, n = random.int(1, 2); k < n; k += 1) {
        list.push(random.chance(0.9) ? random.pick(words).id : 'gone');
      }
      term.words = list;
    }
    if (random.chance(0.6)) term.domain = random.pick(DOMAINS);
    terms.push(term);
  }
  const attributes: Record<string, unknown>[] = [];
  for (let i = 0, count = random.int(1, 5); i < count; i += 1) {
    const attribute: Record<string, unknown> = { id: `a${i}` };
    const roll = random.next();
    if (roll < 0.2 && terms.length > 0) {
      const term = random.pick(terms);
      attribute.term = term.id;
      attribute.name = random.chance(0.8) ? term.name : composed();
    } else if (roll < 0.25) {
      attribute.term = 'nope';
      attribute.name = composed();
    } else {
      attribute.name =
        terms.length > 0 && random.chance(0.3)
          ? random.pick(terms).name
          : composed();
    }
    if (random.chance(0.05)) attribute.name = ' ';
    if (random.chance(0.8)) {
      attribute.physical = {
        name: random.pick([
          'A',
          'B',
          'AB',
          'A_B',
          'A_A',
          'B_A',
          'A___B',
          'P',
          'A_B_A',
          'W0',
          'W0_W1',
          'W1_W2',
        ]),
      };
    }
    const scopes = [undefined, undefined, 'logical', 'physical', 'both'];
    const scope = random.pick(scopes);
    if (scope !== undefined) attribute.scope = scope;
    if (random.chance(0.6)) attribute.domain = random.pick(DOMAINS);
    else if (random.chance(0.3)) attribute.type = { base: 'integer' };
    if (random.chance(0.1)) {
      attribute.migratedFrom = [{ relationship: 'r', attribute: 'x' }];
      if (random.chance(0.6)) attribute.rolenamed = true;
    }
    attributes.push(attribute);
  }
  const half = random.int(0, words.length);
  const termsHalf = random.int(0, terms.length);
  return handModel({
    dictionaries: [
      dictionaryItem('dictionary/a.yaml', {
        words: words.slice(0, half),
        terms: terms.slice(0, termsHalf),
      }),
      dictionaryItem('dictionary/b.yaml', {
        words: words.slice(half),
        terms: terms.slice(termsHalf),
      }),
    ],
    entities: [
      entityItem('e', {
        ...(random.chance(0.2) ? { scope: 'logical' as const } : {}),
        attributes: attributes as never,
      }),
    ],
  });
}

/** Each attribute's kinds from the report, by its index. */
function kindsOf(report: NamingReport): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const violation of report.violations) {
    if (violation.attribute === undefined) continue;
    const index = Number(/^\/attributes\/(\d+)/.exec(violation.path)![1]);
    out.set(index, [...(out.get(index) ?? []), violation.kind]);
  }
  return out;
}

const outcomeOf = (kinds: string[] | undefined): string =>
  kinds === undefined
    ? 'compliant'
    : kinds.length === 1 && kinds[0] === 'unassessable'
      ? 'unassessable'
      : 'violation';

// `NAMING_SEEDS=<n>` runs seeds 1..n by hand (`NAMING_FROM=<m>` from m); the test keeps 300 fixed.
const COUNT = Number(process.env.NAMING_SEEDS ?? 300);
const FROM = Number(process.env.NAMING_FROM ?? 1);

describe('준수 검사: 따로 만든 판정과 견주기', () => {
  test(`seeds ${FROM}..${COUNT}: each attribute's outcome and kinds are the reference's, also with the dictionary items reversed`, () => {
    let compared = 0;
    let skipped = 0;
    const outcomes = new Map<string, number>();
    const kinds = new Map<string, number>();
    const bases = new Map<string, number>();
    for (let seed = FROM; seed <= COUNT; seed += 1) {
      const model = randomModel(new Random(seed));
      const expected = oracleJudge(model);
      const report = checkNaming(model);
      const reversed = checkNaming({
        ...model,
        dictionaries: [...model.dictionaries].reverse(),
      });
      const got = kindsOf(report);
      const gotReversed = kindsOf(reversed);
      const attributes = model.entities[0]!.data.attributes;
      let all = true;
      for (const one of expected) {
        if (one.outcome === 'too-many') {
          skipped += 1;
          all = false;
          continue;
        }
        compared += 1;
        const attribute = attributes[one.index]!;
        const kindsGot = got.get(one.index);
        expect({
          seed,
          attribute,
          outcome: outcomeOf(kindsGot),
          kinds: kindsGot ?? [],
        }).toEqual({
          seed,
          attribute,
          outcome: one.outcome,
          kinds: one.kinds,
        });
        expect({
          seed,
          attribute,
          outcome: outcomeOf(gotReversed.get(one.index)),
          kinds: gotReversed.get(one.index) ?? [],
        }).toEqual({ seed, attribute, outcome: one.outcome, kinds: one.kinds });
        outcomes.set(one.outcome, (outcomes.get(one.outcome) ?? 0) + 1);
        for (const kind of one.kinds)
          kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
        // AC-09 "덧붙여": the status of namingFor and the kinds agree.
        const status = namingFor(model, {
          name: attribute.name,
          ...(typeof attribute.term === 'string'
            ? { term: attribute.term }
            : {}),
        }).status;
        bases.set(status, (bases.get(status) ?? 0) + 1);
        if (status === 'unknown-term' || status === 'term-name') {
          expect(one.kinds).toEqual(['term']);
        } else if (
          status === 'unmatched' ||
          status === 'blank' ||
          status === 'too-long'
        ) {
          expect(one.kinds).toEqual(['unknown-word']);
        } else {
          expect(one.kinds).not.toContain('term');
          expect(one.kinds).not.toContain('unknown-word');
        }
      }
      // The targets: every attribute the report speaks of is one the reference judged.
      const judged = new Set(expected.map((one) => one.index));
      for (const index of got.keys()) expect(judged.has(index)).toBe(true);
      if (all) {
        const count = (outcome: string) =>
          expected.filter((one) => one.outcome === outcome).length;
        expect({
          seed,
          checked: report.checked,
          compliant: report.compliant,
          unassessable: report.unassessable,
        }).toEqual({
          seed,
          checked: count('compliant') + count('violation'),
          compliant: count('compliant'),
          unassessable: count('unassessable'),
        });
      }
      // The term check.
      const terms = report.violations
        .filter((one) => one.attribute === undefined)
        .map((one) => ({
          file: one.file,
          index: Number(/^\/terms\/(\d+)/.exec(one.path)![1]),
        }));
      expect({ seed, terms }).toEqual({ seed, terms: oracleTermChecks(model) });
    }
    const total = compared + skipped;
    expect(compared).toBeGreaterThanOrEqual(total * 0.9);
    for (const outcome of ['compliant', 'violation', 'unassessable']) {
      expect(outcomes.get(outcome) ?? 0, outcome).toBeGreaterThan(0);
    }
    for (const kind of [
      'unknown-word',
      'term',
      'abbreviation',
      'domain',
      'unassessable',
    ]) {
      expect(kinds.get(kind) ?? 0, kind).toBeGreaterThan(0);
    }
    expect(bases.get('term') ?? 0).toBeGreaterThan(0);
    expect(bases.get('words') ?? 0).toBeGreaterThan(0);
    if (process.env.NAMING_SEEDS !== undefined) {
      process.stderr.write(
        `${JSON.stringify({
          total,
          compared,
          skipped,
          outcomes: Object.fromEntries(outcomes),
          kinds: Object.fromEntries(kinds),
          bases: Object.fromEntries(bases),
        })}\n`,
      );
    }
  }, 600_000); // a large count by hand takes its time
});
