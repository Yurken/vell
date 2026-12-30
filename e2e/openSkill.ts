import type { Page } from '@playwright/test'

export async function openSkill(page: Page, name: string) {
  await page.locator('#shell').waitFor()
  const open = page.getByRole('button', { name: '打开 Vell', exact: true })
  if (await open.isVisible()) await open.click()
  const chat = page.locator('#right')
  const input = chat.getByRole('textbox', { name: 'Vell 任务说明', exact: true })
  if (!(await input.isVisible())) await chat.getByRole('button', { name: 'Vell', exact: true }).click()
  await input.press('Control+/')
  const chooser = page.getByRole('dialog', { name: '选择技能', exact: true })
  await chooser.getByRole('button', { name, exact: true }).click()
}
