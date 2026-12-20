/**
 * `sampleWithin` (support/poll.ts), the wait of `external.spec.ts` for an
 * outside change (FR-07's limit, AC-16): with a fake sampler and clock, no
 * page. The deadline runs from `since`, the time just before the outside
 * change, and a sample received after it fails even when it is the one
 * awaited.
 */
import { expect, test } from '@playwright/test';
import { sampleWithin, type SampleClock } from './support/poll';

/**
 * A fake clock and sampler: sample `i` is `samples[i].value`, received at
 * `samples[i].at`; the clock reads that time once the sample is in. Sleeping
 * does not move the clock (the next sample's `at` does).
 */
function script(samples: { at: number; value: string }[]) {
  let taken = 0;
  let time = samples[0]?.at ?? 0;
  const clock: SampleClock = {
    now: () => time,
    sleep: async () => {},
  };
  const take = async () => {
    const next = samples[taken];
    if (!next) throw new Error('No more samples');
    taken += 1;
    time = next.at;
    return next.value;
  };
  return { clock, take, taken: () => taken };
}

const LIMIT = 3_000;
const SINCE = 10_000;

test.describe('sampleWithin: the deadline of an outside change (FR-07, AC-16)', () => {
  test('a sample that is done within the limit after since is given back', async () => {
    const { clock, take, taken } = script([
      { at: SINCE + 1_200, value: 'old' },
      { at: SINCE + LIMIT, value: 'new' },
    ]);
    await expect(
      sampleWithin(take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'new',
        clock,
      }),
    ).resolves.toBe('new');
    expect(taken()).toBe(2);
  });

  test('a sample that is done 1 ms past the limit fails', async () => {
    const { clock, take } = script([
      { at: SINCE + 1_200, value: 'old' },
      { at: SINCE + LIMIT + 1, value: 'new' },
    ]);
    await expect(
      sampleWithin(take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'new',
        clock,
      }),
    ).rejects.toThrow(`Not seen within ${LIMIT} ms`);
  });

  test('the first sample, done but received past the limit, fails: the deadline runs from since, not from the call', async () => {
    // Called late (the write and its evaluate took the time): the first
    // sample is already 3,062 ms after the change.
    const { clock, take } = script([{ at: SINCE + 3_062, value: 'new' }]);
    await expect(
      sampleWithin(take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'new',
        clock,
      }),
    ).rejects.toThrow(`Not seen within ${LIMIT} ms`);
  });

  test('a sample never done fails at the first sample past the limit', async () => {
    const { clock, take, taken } = script([
      { at: SINCE + 100, value: 'old' },
      { at: SINCE + 2_900, value: 'old' },
      { at: SINCE + 3_050, value: 'old' },
      { at: SINCE + 3_150, value: 'old' },
    ]);
    await expect(
      sampleWithin(take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'new',
        clock,
      }),
    ).rejects.toThrow(`Not seen within ${LIMIT} ms`);
    expect(taken()).toBe(3);
  });

  test('each is asserted on every sample on the way, and its failure is the failure', async () => {
    const seen: string[] = [];
    const { clock, take } = script([
      { at: SINCE + 100, value: 'a' },
      { at: SINCE + 200, value: 'b' },
      { at: SINCE + 300, value: 'done' },
    ]);
    await expect(
      sampleWithin(take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'done',
        each: (now) => seen.push(now),
        clock,
      }),
    ).resolves.toBe('done');
    expect(seen).toEqual(['a', 'b', 'done']);

    const bad = script([
      { at: SINCE + 100, value: 'a' },
      { at: SINCE + 200, value: 'band' },
      { at: SINCE + 300, value: 'done' },
    ]);
    await expect(
      sampleWithin(bad.take, {
        since: SINCE,
        limit: LIMIT,
        done: (now) => now === 'done',
        each: (now) => {
          if (now === 'band') throw new Error('a band showed');
        },
        clock: bad.clock,
      }),
    ).rejects.toThrow('a band showed');
  });
});
