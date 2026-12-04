import { expect, test, type Browser } from '@playwright/test';
import {
  ACTIONS,
  drive,
  panePoint,
  toView,
  type ActionName,
} from './perf/inputs';
import { summarize, type TraceEvent } from './perf/summarize';
import { bigModel } from './support/big';
import { erdReady, idleState, whenIdle, type PageErd } from './support/idle';
import { toNumbers, writeOpfsFiles, type ByteFiles } from './support/opfs';

/** AC-13's budgets. */
const BUDGET = {
  busyPerFrameMs: 15,
  zoomBeginMainFrameP95Ms: 50,
  firstScreenMs: 2000,
  heapMB: 64,
} as const;
const ROUNDS = 2;
const RUNS = 3;
const FOLDER = 'big';
const VIEWPORT = { width: 1920, height: 1080 };
const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'cc',
  'gpu',
  'viz',
  'toplevel',
];

interface Run {
  firstScreenMs: number;
  heapMB: number;
  actions: Record<
    ActionName,
    {
      task: number;
      mainP95: number;
      frames: number;
      nodesInDom: number;
      edgesInDom: number;
    }
  >;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * One measured run in a new context (its own OPFS and memory): the model
 * written to OPFS, a page at `#/m/./all` opening it with `openOpfsFolder`,
 * the first screen between the two marks (P-02) and the heap then, and the
 * four interactions traced.
 */
async function measure(
  browser: Browser,
  baseURL: string,
  files: ByteFiles,
): Promise<Run> {
  const context = await browser.newContext({ baseURL, viewport: VIEWPORT });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await writeOpfsFiles(page, FOLDER, files);
    await page.goto('about:blank');
    await page.goto('/#/m/./all');
    await erdReady(page);
    expect((await idleState(page)).status).toBe('start');
    await page.evaluate(
      (name) =>
        (window as unknown as { __erd: PageErd }).__erd.openOpfsFolder(name),
      FOLDER,
    );
    await page.waitForFunction(
      () => performance.getEntriesByName('erd:canvas-ready').length > 0,
      null,
      { timeout: 60_000 },
    );
    const firstScreenMs = await page.evaluate(() => {
      const loaded = performance.getEntriesByName('erd:model-loaded');
      const ready = performance.getEntriesByName('erd:canvas-ready');
      if (loaded.length !== 1 || ready.length !== 1) {
        throw new Error(
          `${loaded.length} model-loaded and ${ready.length} canvas-ready marks`,
        );
      }
      return ready[0].startTime - loaded[0].startTime;
    });
    const cdp = await context.newCDPSession(page);
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    await cdp.detach();
    const state = await idleState(page);
    expect(state).toMatchObject({ status: 'ready', activeTab: '*' });

    const actions = {} as Run['actions'];
    for (const name of Object.keys(ACTIONS) as ActionName[]) {
      const { view, kind } = ACTIONS[name];
      await toView(page, view);
      const point = await panePoint(page);
      // What is drawn, as the P4 bench printed it, so a run can be set beside
      // E.7's values (this canvas is narrower than the bench's 1920 px).
      const inDom = await page.evaluate(() => ({
        nodesInDom: document.querySelectorAll('.react-flow__node').length,
        edgesInDom: document.querySelectorAll(
          '[data-testid^="edge-"], [data-testid^="subtype-link-"]',
        ).length,
      }));
      await browser.startTracing(page, { categories: TRACE_CATEGORIES });
      const moved = await drive(page, kind, point);
      const trace = JSON.parse((await browser.stopTracing()).toString()) as
        TraceEvent[] | { traceEvents: TraceEvent[] };
      const summary = summarize(
        Array.isArray(trace) ? trace : trace.traceEvents,
      );
      await whenIdle(page);
      expect(moved, `${name} moved the canvas`).toBe(true);
      actions[name] = {
        task: summary.task,
        mainP95: summary.mainP95,
        frames: summary.frames,
        ...inDom,
      };
    }
    return {
      firstScreenMs: Math.round(firstScreenMs),
      heapMB: Math.round((usedSize / 1024 / 1024) * 10) / 10,
      actions,
    };
  } finally {
    await context.close();
  }
}

/** The medians of `runs` and what of them is over AC-13's budgets. */
function judge(runs: Run[]) {
  const pick = (value: (run: Run) => number) => median(runs.map(value));
  const medians = {
    firstScreenMs: pick((run) => run.firstScreenMs),
    heapMB: pick((run) => run.heapMB),
    ...Object.fromEntries(
      (Object.keys(ACTIONS) as ActionName[]).flatMap((name) => [
        [`${name}.task`, pick((run) => run.actions[name].task)],
        [`${name}.mainP95`, pick((run) => run.actions[name].mainP95)],
      ]),
    ),
  } as Record<string, number>;
  const over: string[] = [];
  for (const name of Object.keys(ACTIONS) as ActionName[]) {
    if (medians[`${name}.task`] > BUDGET.busyPerFrameMs) {
      over.push(`${name} busy/frame ${medians[`${name}.task`]} ms`);
    }
  }
  for (const name of ['zoomZ1', 'zoomFit'] as const) {
    if (medians[`${name}.mainP95`] > BUDGET.zoomBeginMainFrameP95Ms) {
      over.push(`${name} BeginMainFrame p95 ${medians[`${name}.mainP95`]} ms`);
    }
  }
  if (medians.firstScreenMs > BUDGET.firstScreenMs) {
    over.push(`first screen ${medians.firstScreenMs} ms`);
  }
  if (medians.heapMB > BUDGET.heapMB) {
    over.push(`first-screen heap ${medians.heapMB} MB`);
  }
  return { medians, over };
}

test.describe('AC-13 성능', () => {
  test('AC-13: the 363-table whole-model tab is within budget (median of 3 runs, once more when over)', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(900_000);
    const files: ByteFiles = {};
    for (const [path, text] of Object.entries(bigModel())) {
      files[path] = toNumbers(text);
    }
    let last: ReturnType<typeof judge> | undefined;
    for (let round = 1; round <= ROUNDS; round += 1) {
      const runs: Run[] = [];
      for (let k = 1; k <= RUNS; k += 1) {
        const run = await measure(browser, baseURL ?? '', files);
        console.log(`AC-13 round ${round} run ${k} ${JSON.stringify(run)}`);
        runs.push(run);
      }
      last = judge(runs);
      console.log(
        `AC-13 round ${round} medians ${JSON.stringify(last.medians)}` +
          (last.over.length === 0
            ? ' within budget'
            : ` over: ${last.over.join('; ')}`),
      );
      if (last.over.length === 0) break;
    }
    expect(last?.over).toEqual([]);
  });
});
