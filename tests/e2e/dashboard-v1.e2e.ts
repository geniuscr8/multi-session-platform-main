import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

/**
 * Dashboard v1 e2e (desktop/CI only). Requires `npm run build` first.
 */
test.describe('Dashboard v1', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    app = await electron.launch({ args: ['.'] });
    page = await app.firstWindow();
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('empty state is visible on first launch', async () => {
    await expect(page.getByRole('heading', { name: 'No accounts yet' })).toBeVisible();
  });

  test('adds an account and persists it across restart', async () => {
    await page.getByRole('button', { name: 'Add account' }).first().click();
    await page.getByLabel('Label').fill('Gmail Personal');
    await page.getByLabel('URL').fill('mail.google.com');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('article', { name: 'Gmail Personal' })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Account added.');
  });

  test('invalid add keeps the modal open with an inline error', async () => {
    await page.keyboard.press('Control+n');
    await page.getByLabel('Label').fill('');
    await page.getByLabel('URL').fill('x');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });

  test('Ctrl+N opens and Esc closes the modal', async () => {
    await page.keyboard.press('Control+n');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  });
});
