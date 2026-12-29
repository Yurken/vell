import type { Page } from '@playwright/test'

export async function openComparison(page: Page) {
  await page.locator('#left, #rail').getByRole('button', { name: '文献库', exact: true }).click()
  await page
    .locator('.lib-root')
    .getByRole('button', { name: /^对比文献/ })
    .click()
}
