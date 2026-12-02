import { afterEach, describe, expect, test } from 'vitest';
import { createFakeClock, type FakeClock } from '../testing/clock';
import {
  createFakeDocument,
  createFakeWindow,
  type FakeDocument,
  type FakeTarget,
} from '../testing/doc';
import { createSignalCollector, type SignalCollector } from './signals';

interface Rig {
  clock: FakeClock;
  doc: FakeDocument;
  win: FakeTarget;
  collector: SignalCollector;
  /** Reloads started so far. */
  started: number;
  /** Ends the reload that is running (they run one at a time). */
  finish(): Promise<void>;
  /** Makes the running reload reject instead. */
  fail(): Promise<void>;
}

let rig: Rig | undefined;

/** A collector whose reloads wait for the test to end them. */
function setUp(): Rig {
  const clock = createFakeClock();
  const doc = createFakeDocument();
  const win = createFakeWindow();
  const running: { resolve(): void; reject(error: unknown): void }[] = [];
  const made: Rig = {
    clock,
    doc,
    win,
    started: 0,
    collector: createSignalCollector({
      clock,
      doc,
      win,
      reload: () => {
        made.started += 1;
        return new Promise<void>((resolve, reject) => {
          running.push({ resolve, reject });
        });
      },
    }),
    async finish() {
      running.shift()?.resolve();
      await clock.flush();
    },
    async fail() {
      running.shift()?.reject(new Error('read failed'));
      await clock.flush();
    },
  };
  rig = made;
  return made;
}

afterEach(() => {
  if (rig === undefined) return;
  rig.collector.stop();
  // Nothing outlives a stopped collector (plan 2장 16).
  expect(rig.clock.pending()).toBe(0);
  expect(rig.doc.listeners()).toBe(0);
  expect(rig.win.listeners()).toBe(0);
  rig = undefined;
});

describe('AC-11 모으기', () => {
  test('reloads 300 ms after a single signal, not before', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(299);
    expect(r.started).toBe(0);
    await r.clock.advance(1);
    expect(r.started).toBe(1);
  });

  test('waits for 300 ms of quiet after the last signal', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(200);
    r.collector.signal();
    await r.clock.advance(299);
    expect(r.started).toBe(0);
    await r.clock.advance(1);
    expect(r.started).toBe(1);
  });

  test('reloads 2 seconds after the first signal at the latest, even while signals keep coming', async () => {
    const r = setUp();
    r.collector.signal();
    for (let at = 200; at < 2_000; at += 200) {
      await r.clock.advance(200);
      expect(r.started).toBe(0);
      r.collector.signal();
    }
    await r.clock.advance(199);
    expect(r.started).toBe(0);
    await r.clock.advance(1);
    expect(r.started).toBe(1);
    await r.finish();
    await r.clock.advance(5_000);
    expect(r.started).toBe(1);
  });

  test('gathers many signals into one reload', async () => {
    const r = setUp();
    for (let i = 0; i < 20; i++) r.collector.signal();
    await r.clock.advance(1_000);
    expect(r.started).toBe(1);
  });

  test('counts the document becoming visible as a signal', async () => {
    const r = setUp();
    r.doc.setVisibility('hidden');
    await r.clock.advance(1_000);
    expect(r.started).toBe(0);
    r.doc.setVisibility('visible');
    await r.clock.advance(300);
    expect(r.started).toBe(1);
  });

  test('counts the window taking focus as a signal', async () => {
    const r = setUp();
    r.win.fire('focus');
    await r.clock.advance(300);
    expect(r.started).toBe(1);
  });

  test('gathers a watch signal, visibilitychange and focus into one reload', async () => {
    const r = setUp();
    r.collector.signal();
    r.doc.setVisibility('hidden');
    r.doc.setVisibility('visible');
    r.win.fire('focus');
    await r.clock.advance(100);
    r.collector.signal();
    await r.clock.advance(2_000);
    expect(r.started).toBe(1);
  });

  test('reads once more after a reload during which signals came', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(300);
    expect(r.started).toBe(1);
    r.collector.signal();
    r.win.fire('focus');
    await r.clock.advance(3_000);
    // Not read twice at once.
    expect(r.started).toBe(1);
    await r.finish();
    expect(r.started).toBe(2);
    await r.finish();
    await r.clock.advance(3_000);
    expect(r.started).toBe(2);
  });

  test('does not read again after a reload during which no signal came', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(300);
    await r.finish();
    await r.clock.advance(5_000);
    expect(r.started).toBe(1);
  });

  test('starts a new gathering after a reload ends, with its own 2 second limit', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(300);
    await r.finish();
    await r.clock.advance(10_000);
    r.collector.signal();
    await r.clock.advance(299);
    expect(r.started).toBe(1);
    await r.clock.advance(1);
    expect(r.started).toBe(2);
    await r.finish();
  });

  test('keeps gathering after a reload rejects', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(300);
    await r.fail();
    r.collector.signal();
    await r.clock.advance(300);
    expect(r.started).toBe(2);
    await r.finish();
  });

  test('after stop, removes its listeners and timers and ignores signals', async () => {
    const r = setUp();
    r.collector.signal();
    expect(r.clock.pending()).toBe(1);
    expect(r.doc.listeners() + r.win.listeners()).toBe(2);
    r.collector.stop();
    expect(r.clock.pending()).toBe(0);
    expect(r.doc.listeners() + r.win.listeners()).toBe(0);
    r.collector.signal();
    r.win.fire('focus');
    await r.clock.advance(5_000);
    expect(r.started).toBe(0);
  });

  test('does not run the queued reload when stopped during a reload', async () => {
    const r = setUp();
    r.collector.signal();
    await r.clock.advance(300);
    r.collector.signal();
    r.collector.stop();
    await r.finish();
    await r.clock.advance(5_000);
    expect(r.started).toBe(1);
  });
});
