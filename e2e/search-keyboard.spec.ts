import { test, expect, type Page } from '@playwright/test'

const local = (page: Page) => page.getByRole('dialog', { name: '搜索项目' })
const all = (page: Page) => page.getByRole('dialog', { name: '搜索全部项目' })
const active = '.search-entry[aria-current="location"]'
async function open(page: Page, query?: string) {
  await page.keyboard.press('Control+k')
  const field = local(page).getByRole('searchbox')
  await expect(field).toBeFocused()
  if (query) await field.fill(query)
  return field
}

test('项目搜索以方向键定位，返回恢复可见位置，原记录失效时禁止回车跳往首项', async ({ page }) => {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '笔记' }).first().click()
  const note = page.getByLabel('笔记内容')
  for (let i = 0; i < 14; i++) {
    await page.getByRole('button', { name: '新建笔记', exact: true }).click()
    await note.fill('同一主题 · 记录 ' + i)
  }
  const field = await open(page, '同一主题')
  const rows = local(page).locator('.search-entry')
  await expect(rows).toHaveCount(14)
  const last = rows.last()
  const text = await last.locator('span.fill').first().innerText()
  await field.dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true })
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(field).toBeFocused()
  await expect(local(page).locator(active)).toHaveCount(0)
  await field.press('ArrowUp')
  await expect(last).toHaveAttribute('aria-current', 'location')
  await expect(last).toBeInViewport()
  await expect(field).toHaveAttribute('aria-activedescendant', (await last.getAttribute('id'))!)
  await expect(field).toBeFocused()
  await field.press('Enter')
  await expect(note).toHaveValue(text)
  await open(page)
  await expect(last).toBeInViewport()
  await expect(last).toHaveAttribute('aria-current', 'location')
  await field.press('ArrowDown')
  await expect(rows.first()).toHaveAttribute('aria-current', 'location')
  await field.press('ArrowUp')
  await field.press('Enter')
  await expect(local(page)).toHaveCount(0)
  await note.fill('另一个主题')
  await open(page)
  await expect(rows).toHaveCount(13)
  await expect(local(page)).toContainText('原结果已失效')
  await field.press('Enter')
  await expect(field).toBeFocused()
  await expect(note).toHaveValue('另一个主题')
  await field.press('ArrowDown')
  await expect(rows.first()).toHaveAttribute('aria-current', 'location')
  await field.press('Enter')
  await expect(note).toHaveValue(/同一主题/)
})

test('导入期间跳过停用工具和其他项目，解锁后可定位另一项目并回到该条搜索结果', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  const body = page.getByLabel('段落正文')
  await body.fill('两组试验 · 先前研究')
  await page.locator('#left .proj').click()
  const picker = page.getByRole('dialog', { name: '项目', exact: true })
  await picker.getByLabel('项目名称', { exact: true }).fill('第二课题')
  await picker.getByRole('button', { name: '新建项目' }).click()
  await page.getByText('开始写作').click()
  await body.fill('两组试验 · 备份与恢复 · 新研究')
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'pending.pdf') return original.call(this)
      return new Promise<ArrayBuffer>((resolve) =>
        window.addEventListener('finish-import', () => resolve(new ArrayBuffer(0)), { once: true }),
      )
    }
  })
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .first()
    .setInputFiles({
      name: 'pending.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('test'),
    })
  await expect(page.locator('#left .save-state')).toHaveText('正在导入…')
  const field = await open(page, '备份与恢复')
  await expect(local(page).locator('.list-row').first()).toBeDisabled()
  await field.press('ArrowDown')
  await expect(local(page).locator(active)).toContainText('新研究')
  await field.fill('两组试验')
  await local(page).getByRole('button', { name: '全部项目' }).click()
  const global = all(page).getByRole('searchbox')
  const prior = all(page).locator('.list-row').filter({ hasText: '先前研究' })
  await expect(prior).toBeDisabled()
  await global.press('ArrowUp')
  await expect(all(page).locator(active)).toContainText('新研究')
  await global.press('ArrowDown')
  await expect(all(page).locator(active)).toContainText('新研究')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-import')))
  await expect(prior).toBeEnabled()
  await global.press('ArrowDown')
  await expect(all(page).locator(active)).toContainText('先前研究')
  await global.press('Enter')
  await expect(body).toHaveValue('两组试验 · 先前研究')
  await page.getByRole('button', { name: '返回原项目', exact: true }).click()
  await expect(all(page).locator(active)).toContainText('先前研究')
  await expect(global).toBeFocused()
  await global.press('ArrowDown')
  await expect(all(page).locator(active)).toContainText('新研究')
})
