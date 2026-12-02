import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  reporter: [['list']],
  timeout: 60_000,
  retries: 0,
  forbidOnly: !!process.env.CI,
  use: { channel: 'chromium', baseURL: 'http://localhost:4311/' },
  // The preview serves the built `dist`: run `pnpm build` first.
  webServer: {
    command: 'pnpm --filter web preview',
    url: 'http://localhost:4311/',
    reuseExistingServer: false,
    timeout: 30_000,
  },
  projects: [
    { name: 'e2e', testIgnore: /perf\.spec\.ts/ },
    { name: 'perf', testMatch: /perf\.spec\.ts/, workers: 1 },
  ],
});
