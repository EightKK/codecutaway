import { expect, test } from '@playwright/test';

test('受注を登録できる', async ({ page }) => {
  await page.goto('/orders/new');
  await page.getByLabel('得意先名').fill('サンプル商事');
  await page.getByRole('button', { name: '登録' }).click();
  await expect(page).toHaveURL('/orders');
});
