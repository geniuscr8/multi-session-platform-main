import { defineConfig } from '@playwright/test';

// Playwright-for-Electron suites must run on a desktop host / Windows,
// macOS, or Linux CI runner (plan Phase 2). They do not run on the
// Android authoring host.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  workers: 1,
  reporter: 'list',
});
