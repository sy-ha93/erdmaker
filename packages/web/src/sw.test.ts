import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { beforeEach, describe, expect, test } from 'vitest';

const TEMPLATE = readFileSync(
  resolve(import.meta.dirname, '../public/sw.js'),
  'utf8',
)
  .replace("'__ERDMAKER_VERSION__'", "'0123456789abcdef'")
  .replace("'__ERDMAKER_FILES__'", '["./"]');

const ORIGIN = 'https://viewer.example';
const SCOPE = `${ORIGIN}/erdmaker/`;
const INDEX = { body: 'index.html' };
const SCRIPT = { body: 'assets/index.js' };
const NETWORK = { body: 'network' };
const CACHE = 'erdmaker-0123456789abcdef';

interface FakeRequest {
  readonly method: string;
  readonly url: string;
  readonly mode: string;
}

/** One run of the worker in a fresh context: what it asked of the caches and the network. */
interface World {
  readonly opened: string[];
  readonly matched: { key: unknown; options: unknown }[];
  readonly fetched: FakeRequest[];
  fetchEvent(request: FakeRequest): Promise<unknown> | undefined;
}

/**
 * Runs the worker template with a fake `self`, `caches` and `fetch`. The
 * cache holds the build's `./` (under its full URL) and one script; `match`
 * finds an entry only by its exact URL, as the browser's does without the
 * worker's own rules.
 */
function world(): World {
  const listeners = new Map<string, (event: unknown) => void>();
  const stored = new Map<string, unknown>([
    [SCOPE, INDEX],
    [`${SCOPE}assets/index.js`, SCRIPT],
  ]);
  const opened: string[] = [];
  const matched: World['matched'] = [];
  const fetched: FakeRequest[] = [];
  const cache = {
    match: (key: string | FakeRequest, options?: unknown) => {
      matched.push({ key, options });
      return Promise.resolve(
        stored.get(typeof key === 'string' ? key : key.url),
      );
    },
  };
  const context = createContext({
    URL,
    self: {
      location: { origin: ORIGIN },
      registration: { scope: SCOPE },
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
    },
    caches: {
      open: (name: string) => {
        opened.push(name);
        return Promise.resolve(cache);
      },
    },
    fetch: (request: FakeRequest) => {
      fetched.push(request);
      return Promise.resolve(NETWORK);
    },
  });
  runInContext(TEMPLATE, context);
  return {
    opened,
    matched,
    fetched,
    fetchEvent(request) {
      let answer: Promise<unknown> | undefined;
      listeners.get('fetch')?.({
        request,
        respondWith: (promise: Promise<unknown>) => {
          answer = promise;
        },
      });
      return answer;
    },
  };
}

const get = (url: string, mode = 'cors'): FakeRequest => ({
  method: 'GET',
  url,
  mode,
});

describe('FR-17 서비스 워커의 fetch', () => {
  let w: World;
  beforeEach(() => {
    w = world();
  });

  test('leaves a request that is not GET to the network (no respondWith)', () => {
    expect(
      w.fetchEvent({ method: 'POST', url: `${SCOPE}x`, mode: 'cors' }),
    ).toBeUndefined();
    expect(
      w.fetchEvent({ method: 'HEAD', url: SCOPE, mode: 'navigate' }),
    ).toBeUndefined();
    expect(w.matched).toEqual([]);
  });

  test('leaves a request to another origin to the network (no respondWith)', () => {
    expect(
      w.fetchEvent(get('https://fonts.example/erdmaker/assets/index.js')),
    ).toBeUndefined();
    expect(
      w.fetchEvent(get('https://other.example/erdmaker/', 'navigate')),
    ).toBeUndefined();
    expect(w.matched).toEqual([]);
  });

  test("answers a navigation with a query and a hash with the scope's ./", async () => {
    await expect(
      w.fetchEvent(get(`${SCOPE}?x=1#/m/./table/order`, 'navigate')),
    ).resolves.toBe(INDEX);
    await expect(
      w.fetchEvent(get(`${SCOPE}index.html`, 'navigate')),
    ).resolves.toBe(INDEX);
    expect(w.matched.map((call) => call.key)).toEqual([SCOPE, SCOPE]);
    expect(w.opened).toEqual([CACHE, CACHE]);
    expect(w.fetched).toEqual([]);
  });

  test('answers another GET from the cache, ignoring Vary', async () => {
    const request = get(`${SCOPE}assets/index.js`);
    await expect(w.fetchEvent(request)).resolves.toBe(SCRIPT);
    expect(w.matched).toEqual([
      { key: request, options: { ignoreVary: true } },
    ]);
    expect(w.opened).toEqual([CACHE]);
    expect(w.fetched).toEqual([]);
  });

  test('goes to the network for a GET the cache does not hold', async () => {
    const request = get(`${SCOPE}not-built.json`);
    await expect(w.fetchEvent(request)).resolves.toBe(NETWORK);
    expect(w.matched).toEqual([
      { key: request, options: { ignoreVary: true } },
    ]);
    expect(w.fetched).toEqual([request]);
  });
});
