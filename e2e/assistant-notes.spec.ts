import { test, expect } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'

test('从摘录侧栏插入无 PDF 的笔记，来源页能回到确切笔记', async ({ page }) => {
  await page.goto('/')
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '单独的文本笔记')
  const panel = page.locator('#right')
  await panel.getByRole('button', { name: '摘录', exact: true }).click()
  await panel.getByRole('button', { name: '用于文稿', exact: true }).click()
  await page.getByRole('button', { name: '插入段落', exact: true }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue('单独的文本笔记')
  await expect(panel.locator('.cite')).toHaveCount(0)
  await panel.getByRole('button', { name: /笔记 · 单独的文本笔记/ }).click()
  await expectNote(page, '单独的文本笔记')
})
