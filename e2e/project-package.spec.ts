import { openSkill } from './openSkill'
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

test('在本机核对资料包，报告缺失、变更与未列文件，保留当前稿件', async ({ page }) => {
  let remoteRequests = 0
  await page.route('https://untrusted.invalid/**', async (route) => {
    remoteRequests++
    await route.abort()
  })
  const tool = (name: string) => page.getByRole('button', { name, exact: true })
  const nav = (name: string) => page.locator('#left .nav').filter({ hasText: name }).first().click()
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('文稿标题').fill('交付稿')
  await page.getByLabel('段落正文').fill('样本量为 32。')
  await openSkill(page, '导出研究资料')
  const [file] = await Promise.all([page.waitForEvent('download'), tool('导出 ZIP').click()])
  const original = await readFile(await file.path())
  const contents = unzipSync(original)
  expect(strFromU8(contents['README.md'])).toContain('待核对')
  await page.keyboard.press('Escape')
  await openSkill(page, '核对资料包')
  const dialog = page.getByRole('dialog', { name: '核对资料包' })
  const check = (buffer: Buffer) =>
    dialog.getByLabel('资料包 ZIP').setInputFiles({ name: '本地.zip', mimeType: 'application/zip', buffer })
  await check(original)
  await expect(dialog.getByRole('status')).toContainText('核对通过')
  await dialog.getByText('清单 SHA-256').click()
  await expect(dialog.locator('code')).toHaveText(/^[0-9a-f]{64}$/)
  delete contents['实验.json']
  contents['Drafts/1-交付稿.tex'] = strToU8('![标签](https://untrusted.invalid/load)')
  contents['未导入.html'] = strToU8('<img src="https://untrusted.invalid/image">')
  await check(Buffer.from(zipSync(contents)))
  await expect(dialog.getByRole('status')).toHaveText('发现 3 项异常')
  for (const [name, state] of [
    ['实验.json', '缺失'],
    ['Drafts/1-交付稿.tex', '已变更'],
    ['未导入.html', '清单外'],
  ]) {
    await expect(dialog.locator('.package-results .row').filter({ hasText: name })).toContainText(state)
  }
  await expect(dialog.locator('img, iframe, a')).toHaveCount(0)
  delete contents['SHA256SUMS']
  await check(Buffer.from(zipSync(contents)))
  await expect(dialog.getByRole('alert')).toContainText('未找到 SHA256SUMS')
  await expect(dialog.locator('.package-results')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await nav('写作')
  await expect(page.getByLabel('段落正文')).toHaveValue('样本量为 32。')
  expect(remoteRequests).toEqual(0)
})
