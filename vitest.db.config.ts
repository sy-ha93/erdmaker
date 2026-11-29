import { defineConfig } from 'vitest/config';

// `pnpm test:db` only (docs/specs/ddl-export.md FR-13): the tests that
// connect to PostgreSQL and MySQL. `vitest.config.ts` never includes them.
export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.dbtest.ts'],
    fileParallelism: false,
    // Waiting for a server takes up to 30 s, and the cleanup after it must
    // still fit: the default 10 s would cut the wait short.
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // The default reporter keeps the console of passing files to itself,
    // and the output must show each server's `version()` (AC-12).
    reporters: ['verbose'],
  },
});
