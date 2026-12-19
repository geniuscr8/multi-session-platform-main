import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

/**
 * Phase 2 smoke e2e (desktop hosts / desktop CI only — plan §10B).
 * Requires a prior `npm run build`. Does not run on the Android
 * authoring host.
 */
test.describe('Phase 2 smoke', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    app = await electron.launch({ args: ['.'] });
    page = await app.firstWindow();
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('window opens titled Multi-Session Platform', async () => {
    await expect(page).toHaveTitle('Multi-Session Platform');
    await expect(page.getByRole('heading', { name: 'Multi-Session Platform' })).toBeVisible();
  });

  test('window.api keys match the contract and require is undefined', async () => {
    const result = await page.evaluate(() => {
      const g = globalThis as unknown as {
        window: Record<string, unknown>;
        require?: unknown;
        process?: unknown;
      };
      const api = g.window['api'] as Record<string, unknown> | undefined;
      return {
        apiKeys: api !== undefined ? Object.keys(api) : [],
        hasRequire: typeof g.require,
        hasProcess: typeof g.process,
      };
    });
    expect(result.apiKeys).toEqual(['app', 'accounts', 'groups', 'settings', 'notifications']);
    expect(result.hasRequire).toBe('undefined');
    expect(result.hasProcess).toBe('undefined');
  });

  test('app:getVersion returns version/electron/node', async () => {
    const result = await page.evaluate(async () => {
      const g = globalThis as unknown as {
        window: { api: { app: { getVersion: () => Promise<unknown> } } };
      };
      return g.window.api.app.getVersion();
    });
    expect(result).toMatchObject({ ok: true });
  });
});
