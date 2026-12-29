import { expect, test } from '@playwright/test'
import { metadataPaper } from './metadataPaper'

test('文献库自动预览本机 PDF，筛选与展开只影响展示，保留真实书目', async ({ page }) => {
  await page.goto('/')
  const external: string[] = []
  page.on('request', (r) => {
    if (r.url().startsWith('https:')) external.push(r.url())
  })
  const library = () => page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(metadataPaper('New_Paper_2024.pdf', 'revision'))
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  await library()
  const row = page.locator('.lib-entry')
  await expect(row.locator('.lib-open')).toHaveText('Offline article')
  await expect(row).toContainText('Grace Lee')
  await expect(row).toContainText('Journal of Examples')
  await expect(row.locator('.lib-date')).toContainText('2023')
  await page.getByLabel('筛选文献').fill('Grace New_Paper')
  await row.getByRole('button', { name: '文献详情' }).click()
  await expect(row).toContainText('New_Paper_2024.pdf')
  await row.getByRole('button', { name: '编辑文献信息' }).click()
  const d = page.getByRole('dialog')
  await expect(d.getByLabel('标题', { exact: true })).toHaveValue('New_Paper_2024')
  await expect(d.getByLabel('作者', { exact: true })).toHaveValue('')
  await d.getByRole('button', { name: '取消' }).click()
  await row.locator('.lib-open').click()
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence')
  expect(external).toEqual([])
})

test('只有书目的论文原地展开，筛选和补全文仍可单独操作', async ({ page }) => {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('发现文献').click()
  await button('RIS / BibTeX / Zotero').click()
  await page
    .getByLabel('书目内容')
    .fill('@article{x,title={A new reference},author={Jane},year={2023},abstract={An abstract.}}')
  await button('预览导入').click()
  await button('加入项目 · 1').click()
  await expect(page.locator('.lib-snippet')).toHaveText('An abstract.')
  await button('A new reference').click()
  await expect(page.locator('.lib-detail')).toContainText('An abstract.')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button('补充全文')).toBeEnabled()
  await button('待筛选').click()
  await expect(page.getByRole('dialog', { name: '筛选文献' })).toBeVisible()
})
