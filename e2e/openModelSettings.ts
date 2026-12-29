import { expect, type Page } from '@playwright/test'

export async function openModelSettings(page: Page) {
  const settings = page.locator('#left, #rail').getByRole('button', { name: '设置', exact: true })
  const expand = page.getByRole('button', { name: '项目导航', exact: true })
  await expect(settings.or(expand)).toBeVisible()
  if (await expand.isVisible()) await expand.click()
  await settings.click()
  const dialog = page.getByRole('dialog', { name: '设置', exact: true })
  await dialog.getByRole('button', { name: '模型与用量', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '模型设置', exact: true })).toBeVisible()
}
