import { createMemoryFileSystem } from '@erdmaker/core';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { act, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { StoreContext } from '../ui/store-context';
import { fakeHandle, setUpController, type Harness } from './controller';
import { exampleJson } from '../../build/example';

/**
 * The example model's files. Component tests run in happy-dom, where
 * `import.meta.url` is no file URL: the repository is found from the working
 * folder instead.
 */
export function example(): Record<string, string> {
  let dir = process.cwd();
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const up = dirname(dir);
    if (up === dir) throw new Error('No repository above the working folder');
    dir = up;
  }
  return exampleJson(join(dir, 'format', 'v0', 'examples', 'shop'));
}

/** The harnesses made in a test file, torn down after each test. */
export const openedApps: Harness[] = [];

/** A controller that opened `files` as a picked folder (the example by default). */
export async function openApp(
  files: Readonly<Record<string, string>> = example(),
  options: { hash?: string; name?: string } = {},
): Promise<Harness> {
  const h = setUpController({ hash: options.hash });
  openedApps.push(h);
  const root = fakeHandle(options.name ?? 'shop');
  h.adapters.set(root, createMemoryFileSystem(files));
  await h.openPicked(root);
  return h;
}

/** Renders `node` with the harness's store. */
export function renderWith(h: Harness, node: ReactNode) {
  return render(<StoreContext value={h.store}>{node}</StoreContext>);
}

/** Runs a change of the store where React sees it. */
export function change(work: () => void): void {
  act(work);
}

export function tearDownApps(): void {
  for (const h of openedApps.splice(0)) h.tearDown();
}
