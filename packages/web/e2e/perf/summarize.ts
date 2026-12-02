/** One event of a Chromium trace (the fields this summary reads). */
export interface TraceEvent {
  ph: string;
  name: string;
  pid: number;
  tid: number;
  ts: number;
  dur?: number;
  args?: { name?: string };
}

/**
 * One interaction's cost from its Chromium trace, per frame (a frame is one
 * `ProxyMain::BeginMainFrame` on the renderer main thread), in ms:
 *
 * - `task`: the renderer main thread's busy time (the union of all its
 *   complete events) per frame. AC-13's "메인 스레드 바쁨/프레임".
 * - `mainP95`: the 95th percentile of the BeginMainFrame durations. AC-13's
 *   "BeginMainFrame p95".
 * - `main`, `wait`, `own`: BeginMainFrame time, the commit wait inside it,
 *   and the difference; `raster`: raster work summed over the workers.
 *
 * The same summary as the canvas spike's benchmark (P4), so the values
 * compare with those of appendix E.7.
 */
export interface Summary {
  frames: number;
  task: number;
  busyMs: number;
  main: number;
  wait: number;
  own: number;
  mainP95: number;
  mainMax: number;
  raster: number;
}

const tenth = (value: number) => Math.round(value * 10) / 10;
const MAIN = 'CrRendererMain';

export function summarize(events: readonly TraceEvent[]): Summary {
  const threads = new Map<string, string>();
  for (const event of events) {
    if (event.ph === 'M' && event.name === 'thread_name') {
      threads.set(`${event.pid}:${event.tid}`, event.args?.name ?? '');
    }
  }
  const threadOf = (event: TraceEvent) =>
    threads.get(`${event.pid}:${event.tid}`) ?? '?';
  const complete = events.filter(
    (event): event is TraceEvent & { dur: number } =>
      event.ph === 'X' && (event.dur ?? 0) > 0,
  );

  const totals = new Map<string, { ms: number; n: number }>();
  for (const event of complete) {
    const key = `${threadOf(event).replace(/\d+$/, '')}|${event.name}`;
    const total = totals.get(key) ?? { ms: 0, n: 0 };
    total.ms += event.dur / 1000;
    total.n += 1;
    totals.set(key, total);
  }
  const frames = totals.get(`${MAIN}|ProxyMain::BeginMainFrame`)?.n ?? 0;
  const perFrame = (key: string) =>
    tenth((totals.get(key)?.ms ?? 0) / Math.max(1, frames));

  const beginMainFrames = complete
    .filter(
      (event) =>
        event.name === 'ProxyMain::BeginMainFrame' &&
        threadOf(event).startsWith(MAIN),
    )
    .map((event) => event.dur / 1000)
    .sort((a, b) => a - b);
  const quantile = (p: number) =>
    beginMainFrames.length === 0
      ? 0
      : tenth(
          beginMainFrames[
            Math.min(
              beginMainFrames.length - 1,
              Math.floor(beginMainFrames.length * p),
            )
          ],
        );

  // The main thread's busy time: the union of its complete events.
  const spans = complete
    .filter((event) => threadOf(event).startsWith(MAIN))
    .map((event) => [event.ts, event.ts + event.dur] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let busyUs = 0;
  let current: [number, number] | null = null;
  for (const [start, end] of spans) {
    if (current === null || start > current[1]) {
      if (current !== null) busyUs += current[1] - current[0];
      current = [start, end];
    } else {
      current[1] = Math.max(current[1], end);
    }
  }
  if (current !== null) busyUs += current[1] - current[0];
  const busyMs = Math.round(busyUs / 1000);

  const main = perFrame(`${MAIN}|ProxyMain::BeginMainFrame`);
  const wait = perFrame(`${MAIN}|LayerTreeHost::WaitForCommitCompletion`);
  const rasterMs =
    (totals.get('ThreadPoolForegroundWorker|RasterTask')?.ms ?? 0) +
    (totals.get('CrGpuMain|RendererRasterWorker')?.ms ?? 0);
  return {
    frames,
    task: tenth(busyMs / Math.max(1, frames)),
    busyMs,
    main,
    wait,
    own: tenth(main - wait),
    mainP95: quantile(0.95),
    mainMax: quantile(1),
    raster: tenth(rasterMs / Math.max(1, frames)),
  };
}
