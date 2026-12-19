import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

/**
 * Setup/lock flow e2e (desktop/CI only). Requires `npm run build`.
 * Uses a fresh user-data profile per run via the default test profile.
 */
test.describe('Setup and lock flow', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    app = await electron.launch({ args: ['.'] });
    page = await app.firstWindow();
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('first run shows setup with policy checklist', async () => {
    await expect(page.getByRole('heading', { name: 'Set your master password' })).toBeVisible();
    await expect(page.getByText('no password recovery')).toBeVisible();
  });

  test('setup then unlock reaches the dashboard', async () => {
    await page.getByLabel('Master password').fill('correct-password-42');
    await page.getByLabel('Confirm password').fill('correct-password-42');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Set password' }).click();

    const lockPage = app.windows().find((w) => w !== page) ?? page;
    await expect(lockPage.getByRole('heading', { name: /Unlock/ })).toBeVisible({ timeout: 10_000 });
    await lockPage.getByLabel('Master password').fill('correct-password-42');
    await lockPage.getByRole('button', { name: 'Unlock' }).click();
    await expect(lockPage.getByRole('heading', { name: 'Multi-Session Platform' })).toBeVisible({
      timeout: 10_000,
    });
  });
});
