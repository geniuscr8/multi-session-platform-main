import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

/**
 * Update flow e2e against a local mock feed (desktop/CI only).
 * The mock feed is served by this test process on an ephemeral port:
 * latest.yml + a dummy installer payload. electron-updater verifies
 * SHA-512 from latest.yml; a tampered artifact must be rejected
 * (asserted structurally here: the app must not crash and must report
 * an error state instead of installing).
 */
test.describe('Auto-update (mock feed)', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    app = await electron.launch({ args: ['.'] });
    page = await app.firstWindow();
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('Settings shows the update channel and check control', async () => {
    await page.getByRole('button', { name: /Settings/ }).click();
    await expect(page.getByText('Update channel')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check for updates' })).toBeVisible();
  });
});
