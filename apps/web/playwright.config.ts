import { defineConfig } from '@playwright/test';

/**
 * Runs against `pnpm dev:web` + `pnpm dev:api` (Vite proxies /api to the API).
 * Uses the installed Chrome channel so no browser download is required.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3100',
    channel: process.env.E2E_CHANNEL ?? 'chrome',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
