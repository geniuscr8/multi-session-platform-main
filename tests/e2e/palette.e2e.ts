import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';

/**
 * Command palette e2e (desktop/CI only). Requires `npm run build`.
 */
test.describe('Command palette', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async () => {
    app = await electron.launch({ args: ['.'] });
    page = await app.firstWindow();
  });

  test.afterAll(async () => {
    await app.close();
  });

  test('Ctrl+K opens, typing filters, Enter opens the account', async () => {
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await expect(palette).toBeVisible();
    await palette.getByLabel('Command search').fill('gm');
    await expect(palette.getByText('Gmail')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(palette).toBeHidden();
  });

  test('Esc closes the palette', async () => {
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
  });
});
