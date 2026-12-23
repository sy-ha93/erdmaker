import {
  createEditor,
  createMemoryFileSystem,
  listReservedFiles,
  loadModel,
} from '@erdmaker/core';
import { expect, test, type Browser, type Page } from '@playwright/test';
import {
  ACTIONS,
  dragMoves,
  drive,
  grabBox,
  measureBurst,
  measureEdit,
  panePoint,
  toView,
  type ActionName,
  type BurstTiming,
  type EditTiming,
} from './perf/inputs';
import { summarize, type TraceEvent } from './perf/summarize';
import { bigModel } from './support/big';
import { erdReady, idleState, whenIdle, type PageErd } from './support/idle';
import { commandLog } from './support/log';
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
  /** More to do on the page once measured. */
  after: (page: Page) => Promise<void> = () => Promise.resolve(),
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
    await after(page);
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

/** AC-14's budgets: an edit to two frames after it, and the long tasks in it. */
const EDIT_BUDGET = { ms: 250, longTasks: 1 } as const;

/**
 * One AC-14 run in a new context: the 363-table model opened on its whole
 * tab, idle, then one `attribute.update` of a definition timed.
 */
async function measureEditRun(
  browser: Browser,
  baseURL: string,
  files: ByteFiles,
  run: number,
): Promise<EditTiming> {
  const context = await browser.newContext({ baseURL, viewport: VIEWPORT });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await writeOpfsFiles(page, FOLDER, files);
    await page.goto('about:blank');
    await page.goto('/#/m/./all');
    await erdReady(page);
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
    await whenIdle(page);
    const state = await idleState(page);
    expect(state).toMatchObject({ status: 'ready', activeTab: '*' });
    // The first entity and its first attribute of its own, as the model has them.
    const target = await page.evaluate(() => {
      const model = (
        window as unknown as {
          __erd: {
            model(): {
              entities: {
                data: {
                  id: string;
                  attributes: { id: string; migratedFrom?: unknown[] }[];
                };
              }[];
            };
          };
        }
      ).__erd.model();
      for (const { data } of model.entities) {
        const own = data.attributes.find(
          (item) => (item.migratedFrom?.length ?? 0) === 0,
        );
        if (own !== undefined) return { entity: data.id, attribute: own.id };
      }
      throw new Error('No attribute of its own in the model');
    });
    await page.waitForTimeout(500);
    const timing = await measureEdit(
      page,
      target.entity,
      target.attribute,
      `AC-14 run ${run}`,
    );
    expect(timing.ok, 'the edit ran').toBe(true);
    // The write and the reload after it end outside the span.
    await whenIdle(page);
    expect((await idleState(page)).edit).toMatchObject({
      save: 'saved',
      pending: false,
    });
    return {
      ...timing,
      ms: Math.round(timing.ms * 10) / 10,
    };
  } finally {
    await context.close();
  }
}

/** What the editor adds before the first screen in Node (spec 7장 4; not a gate). */
async function editorCost(files: Record<string, string>) {
  const fs = createMemoryFileSystem(files);
  const { model } = await loadModel(fs, '');
  let at = performance.now();
  const reservedFiles = await listReservedFiles(fs, '');
  const reservedMs = performance.now() - at;
  at = performance.now();
  createEditor(model, { reservedFiles });
  const editorMs = performance.now() - at;
  return {
    listReservedFilesMs: Math.round(reservedMs * 10) / 10,
    createEditorMs: Math.round(editorMs * 10) / 10,
    reservedFiles: reservedFiles.length,
  };
}

test.describe('AC-14 편집의 지연', () => {
  test('AC-14: an attribute.update in the 363-table model shows within 250 ms (median of 3 runs) with at most one long task', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(600_000);
    const model = bigModel();
    const files: ByteFiles = {};
    for (const [path, text] of Object.entries(model)) {
      files[path] = toNumbers(text);
    }
    console.log(
      `AC-14 editor in Node ${JSON.stringify(await editorCost(model))}`,
    );
    const runs: EditTiming[] = [];
    for (let k = 1; k <= RUNS; k += 1) {
      const run = await measureEditRun(browser, baseURL ?? '', files, k);
      console.log(`AC-14 run ${k} ${JSON.stringify(run)}`);
      runs.push(run);
    }
    const medians = {
      ms: median(runs.map((run) => run.ms)),
      longTasks: median(runs.map((run) => run.longTasks)),
    };
    const over: string[] = [];
    if (medians.ms > EDIT_BUDGET.ms) over.push(`edit ${medians.ms} ms`);
    if (medians.longTasks > EDIT_BUDGET.longTasks) {
      over.push(`${medians.longTasks} long tasks`);
    }
    console.log(
      `AC-14 medians ${JSON.stringify(medians)}` +
        (over.length === 0 ? ' within budget' : ` over: ${over.join('; ')}`),
    );
    expect(over).toEqual([]);
  });
});

/** R9's reference for a drag's busy time per frame: AC-13's, recorded, not a gate. */
const DRAG_REFERENCE_MS = 15;
/** R10's run of edits: how many, and how far apart (over the 300 ms gathering). */
const BURST = { count: 8, gapMs: 600 } as const;

interface DragRun {
  drag: { task: number; mainP95: number; frames: number; nodesInDom: number };
  burst: BurstTiming;
}

/** Waits, up to `timeoutMs`, until the page has applied more reloads than `than`, then for idle. */
async function reloadedPast(
  page: Page,
  than: number,
  timeoutMs = 60_000,
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => (window as unknown as { __erd: PageErd }).__erd.state().reloads,
        ),
      { timeout: timeoutMs, intervals: [100] },
    )
    .toBeGreaterThan(than);
  await whenIdle(page);
}

/** Drags the box along the pan's path, traced; the drop after it is not. */
async function tracedDrag(browser: Browser, page: Page, entity: string) {
  const start = await grabBox(page, entity);
  await browser.startTracing(page, { categories: TRACE_CATEGORIES });
  const moved = await dragMoves(page, entity, start);
  const trace = JSON.parse((await browser.stopTracing()).toString()) as
    TraceEvent[] | { traceEvents: TraceEvent[] };
  await page.mouse.up();
  expect(moved, 'the box followed the drag').toBe(true);
  return summarize(Array.isArray(trace) ? trace : trace.traceEvents);
}

/**
 * One R9·R10 run in a new context: the 363-table model's whole tab, the box
 * nearest the middle at zoom 1 dragged along the pan's path (traced; the
 * drop after it is not), its write and the reload after it waited for, then
 * a run of edits in a row whose reloads are thrown away.
 */
async function measureDragRun(
  browser: Browser,
  baseURL: string,
  files: ByteFiles,
): Promise<DragRun> {
  const context = await browser.newContext({ baseURL, viewport: VIEWPORT });
  try {
    const page = await context.newPage();
    await page.goto('/');
    await writeOpfsFiles(page, FOLDER, files);
    await page.goto('about:blank');
    await page.goto('/#/m/./all');
    await erdReady(page);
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
    // The first reload once watching holds, so it does not fall in a span.
    await reloadedPast(page, 0);
    await toView(page, 'zoom1');
    const chosen = (await idleState(page)).selection as { entity: string };
    const entity = chosen.entity;
    const inDom = await page.evaluate(
      () => document.querySelectorAll('.react-flow__node').length,
    );

    const before = (await idleState(page)).reloads;
    const summary = await tracedDrag(browser, page, entity);
    await whenIdle(page);
    const placed = (await commandLog(page)).at(-1);
    expect(placed).toMatchObject({
      kind: 'execute',
      ok: true,
      command: { type: 'layout.placeNodes' },
    });
    // The drop's write is read again once (its reload may be done already).
    await reloadedPast(page, before);

    const attribute = await page.evaluate((entity) => {
      const model = (
        window as unknown as {
          __erd: {
            model(): {
              entities: {
                data: {
                  id: string;
                  attributes: { id: string; migratedFrom?: unknown[] }[];
                };
              }[];
            };
          };
        }
      ).__erd.model();
      const data = model.entities.find((item) => item.data.id === entity)!.data;
      return data.attributes.find(
        (item) => (item.migratedFrom?.length ?? 0) === 0,
      )!.id;
    }, entity);
    const burst = await measureBurst(
      page,
      entity,
      attribute,
      BURST.count,
      BURST.gapMs,
      (reloads) => reloadedPast(page, reloads),
    );
    // Its own writes: no outside change, the history kept, all saved.
    const state = await idleState(page);
    expect(state.notices).toEqual([]);
    expect(state.edit).toMatchObject({
      save: 'saved',
      pending: false,
      canUndo: true,
    });
    return {
      drag: {
        task: summary.task,
        mainP95: summary.mainP95,
        frames: summary.frames,
        nodesInDom: inDom,
      },
      burst,
    };
  } finally {
    await context.close();
  }
}

test.describe('R9·R10 끌기와 연속 편집 (기록)', () => {
  test('R9·R10: a box dragged in the 363-table model, busy per frame beside 15 ms, and the long tasks of the reloads thrown away in a run of edits (median of 3 runs, recorded)', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(900_000);
    const files: ByteFiles = {};
    for (const [path, text] of Object.entries(bigModel())) {
      files[path] = toNumbers(text);
    }
    const runs: DragRun[] = [];
    for (let k = 1; k <= RUNS; k += 1) {
      const run = await measureDragRun(browser, baseURL ?? '', files);
      console.log(`R9·R10 run ${k} ${JSON.stringify(run)}`);
      runs.push(run);
    }
    const medians = {
      dragTask: median(runs.map((run) => run.drag.task)),
      dragMainP95: median(runs.map((run) => run.drag.mainP95)),
      dragFrames: median(runs.map((run) => run.drag.frames)),
      burstLongTasks: median(runs.map((run) => run.burst.burstLongTasks)),
      burstLongestMs: median(runs.map((run) => run.burst.burstLongestMs)),
      burstReloads: median(runs.map((run) => run.burst.burstReloads)),
      afterLongTasks: median(runs.map((run) => run.burst.afterLongTasks)),
      afterLongestMs: median(runs.map((run) => run.burst.afterLongestMs)),
    };
    console.log(
      `R9·R10 medians ${JSON.stringify(medians)}; drag busy/frame ` +
        (medians.dragTask <= DRAG_REFERENCE_MS ? 'within' : 'over') +
        ` the ${DRAG_REFERENCE_MS} ms reference (recorded, not a gate)`,
    );
    expect(medians.dragFrames).toBeGreaterThan(0);
  });
});

/** The longest the page may stand still while 1,000 tables are arranged (F12). */
const STILL_MS = 100;

/** One arrangement of 1,000 tables and a drag after it. */
interface LayoutTiming {
  ms: number;
  longestStillMs: number;
  dragTask: number;
  dragMainP95: number;
}

test.describe('F12 1,000 테이블', () => {
  test('F12: 1,000 tables pan, zoom and drag within the budget, and 자동 배치 leaves the page running (median of 3 runs)', async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(900_000);
    const files: ByteFiles = {};
    for (const [path, text] of Object.entries(bigModel(1, 1000))) {
      files[path] = toNumbers(text);
    }
    const runs: Run[] = [];
    const layouts: LayoutTiming[] = [];
    for (let k = 1; k <= RUNS; k += 1) {
      const layout = { ms: 0, longestStillMs: 0, dragTask: 0, dragMainP95: 0 };
      const run = await measure(browser, baseURL ?? '', files, async (page) => {
        const button = page.getByTestId('auto-layout');
        // The gaps between frames while the button counts.
        const timed = page.evaluate(
          () =>
            new Promise<{ ms: number; longestStillMs: number }>((resolve) => {
              const counts = () =>
                document
                  .querySelector('[data-testid="auto-layout"]')
                  ?.textContent?.startsWith('멈추기') === true;
              let began = 0;
              let last = 0;
              let longest = 0;
              const frame = (now: number) => {
                if (counts()) {
                  if (began === 0) began = now;
                  else longest = Math.max(longest, now - last);
                  last = now;
                } else if (began > 0) {
                  resolve({ ms: last - began, longestStillMs: longest });
                  return;
                }
                requestAnimationFrame(frame);
              };
              requestAnimationFrame(frame);
            }),
        );
        await button.click();
        Object.assign(layout, await timed);
        await whenIdle(page);
        expect((await commandLog(page)).at(-1)).toMatchObject({
          ok: true,
          command: { type: 'layout.placeNodes', resetEdges: true },
        });
        await toView(page, 'zoom1');
        const { entity } = (await idleState(page)).selection as {
          entity: string;
        };
        const drag = await tracedDrag(browser, page, entity);
        layout.dragTask = drag.task;
        layout.dragMainP95 = drag.mainP95;
      });
      console.log(`F12 run ${k} ${JSON.stringify({ run, layout })}`);
      runs.push(run);
      layouts.push(layout);
    }
    const { medians, over: overAll } = judge(runs);
    // The heap grows with the model: its budget is the 363 tables'.
    const over = overAll.filter((line) => !line.includes('heap'));
    const pick = (key: keyof LayoutTiming) =>
      median(layouts.map((layout) => layout[key]));
    const layout = {
      ms: pick('ms'),
      longestStillMs: pick('longestStillMs'),
      dragTask: pick('dragTask'),
      dragMainP95: pick('dragMainP95'),
    };
    if (layout.dragTask > DRAG_REFERENCE_MS) {
      over.push(`drag busy/frame ${layout.dragTask} ms`);
    }
    if (layout.longestStillMs > STILL_MS) {
      over.push(`still for ${layout.longestStillMs} ms while arranging`);
    }
    console.log(`F12 medians ${JSON.stringify({ medians, layout, over })}`);
    expect(over).toEqual([]);
  });
});
