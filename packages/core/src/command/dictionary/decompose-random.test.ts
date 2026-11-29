import { describe, expect, test } from 'vitest';
import type { ReadonlyModel } from '../../model/types.js';
import { dictionaryItem } from '../../testing/dictionary-models.js';
import { handModel } from '../../testing/editing.js';
import { Random } from '../../testing/generate.js';
import { naiveDecompose } from '../../testing/naive-decompose.js';
import { decomposeTerm } from './naming.js';

/**
 * Small dictionaries over four letters (plan 3.3): at most 8 words, at
 * most two words of one name, some without an abbreviation (or with one
 * that is not one), some not reading, some sharing an id; names of at most
 * 6 code points, with white space now and then.
 */
const LETTERS = ['가', '나', '다', '라'];

function randomText(random: Random, length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += random.pick(LETTERS);
  return out;
}

function randomCase(random: Random): { model: ReadonlyModel; name: string } {
  const words: unknown[] = [];
  const perName = new Map<string, number>();
  const count = random.int(0, 8);
  for (let i = 0; i < count; i += 1) {
    const name = randomText(random, random.int(1, 3));
    if ((perName.get(name) ?? 0) >= 2) continue;
    perName.set(name, (perName.get(name) ?? 0) + 1);
    const word: Record<string, unknown> = {
      id: random.chance(0.1) && i > 0 ? `w${i - 1}` : `w${i}`,
      name: random.chance(0.1) ? ` ${name}` : name,
    };
    const roll = random.next();
    if (roll < 0.7) word.abbreviation = `A${i}`;
    else if (roll < 0.8) word.abbreviation = '';
    else if (roll < 0.85) word.abbreviation = 'X'.repeat(101);
    if (random.chance(0.05)) delete word.name;
    words.push(word);
  }
  // Mostly names made of word names (so there are decompositions to
  // compare), now and then a stray letter or white space.
  let name = '';
  if (random.chance(0.3) || words.length === 0) {
    name = randomText(random, random.int(0, 6));
  } else {
    const target = random.int(1, 6);
    while ([...name].length < target) {
      const word = random.pick(words) as { name?: unknown };
      const text =
        typeof word.name === 'string' && random.chance(0.85)
          ? word.name.trim()
          : random.pick(LETTERS);
      if ([...name].length + [...text].length > 6) break;
      name += text;
    }
  }
  if (random.chance(0.1)) name = ` ${name}`;
  return {
    model: handModel({ dictionaries: [dictionaryItem('d.yaml', { words })] }),
    name,
  };
}

// `DECOMPOSE_SEEDS=<n>` runs seeds 1..n by hand (`DECOMPOSE_FROM=<m>` from m); the test keeps 200 fixed.
const COUNT = Number(process.env.DECOMPOSE_SEEDS ?? 200);
const FROM = Number(process.env.DECOMPOSE_FROM ?? 1);

describe('분해: 참조와 견주기', () => {
  test(`seeds ${FROM}..${COUNT}: the whole answer is the reference's`, () => {
    let compared = 0;
    let skipped = 0;
    const statuses = new Set<string>();
    let several = 0;
    let parts = 0;
    let truncated = 0;
    for (let seed = FROM; seed <= COUNT; seed += 1) {
      const { model, name } = randomCase(new Random(seed));
      const expected = naiveDecompose(model, name);
      if (expected.status === 'too-many') {
        skipped += 1;
        continue;
      }
      compared += 1;
      const answer = decomposeTerm(model, name);
      expect({ seed, name, answer }).toEqual({ seed, name, answer: expected });
      statuses.add(answer.status);
      if (answer.candidates.length >= 2) several += 1;
      if (answer.unmatched.length >= 2) parts += 1;
      if (answer.truncated) truncated += 1;
    }
    const total = COUNT - FROM + 1;
    expect(compared).toBeGreaterThanOrEqual(total * 0.9);
    expect(skipped).toBeLessThanOrEqual(total * 0.1);
    for (const status of ['matched', 'unmatched', 'blank']) {
      expect(statuses).toContain(status);
    }
    expect(several).toBeGreaterThan(0);
    expect(parts).toBeGreaterThan(0);
    if (process.env.DECOMPOSE_SEEDS !== undefined) {
      process.stderr.write(
        JSON.stringify({
          total,
          compared,
          skipped,
          statuses: [...statuses],
          several,
          parts,
          truncated,
        }) + '\n',
      );
    }
  }, 600_000); // a large count by hand takes its time
});
