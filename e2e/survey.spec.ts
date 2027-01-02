import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { openComparison } from './openComparison'

const ris = [
  'TY  - RPRT',
  'TI  - Vell 科研工作区',
  'PY  - 2026',
  'AB  - 研究工具设计。',
  'ER  -',
  'TY  - JOUR',
  'TI  - 跨领域研究',
  'AU  - Lin',
  'DO  - 10.0000/rejected',
  'ER  -',
  'TY  - JOUR',
  'TI  - 另一版本',
  'DO  - https://doi.org/10.0000/REJECTED',
  'ER  -',
].join('\r\n')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const nav = (page: Page, name: string) =>
  page
    .locator('#left')
    .getByRole('button', { name: new RegExp('^' + name) })
    .first()
    .click()
const quote = '按需询问时间范围或筛选标准，'
const pdf = resolve('docs/vell-research-plan.pdf')

async function importRis(page: Page) {
  await page.goto('/')
  await nav(page, '文献库')
  await button(page, '发现文献').click()
  await button(page, 'RIS / BibTeX / Zotero').click()
  await page
    .getByLabel('导入书目')
    .setInputFiles({ name: 'records.ris', mimeType: 'text/plain', buffer: Buffer.from(ris) })
  await expect(page.locator('.lib-choice')).toHaveCount(3)
  await expect(page.locator('.lib-options')).toContainText('重复')
  await button(page, '加入项目 · 2').click()
  await expect(page.locator('.lib-entry')).toHaveCount(2)
}

test('本地书目去重、筛选与排除原因能跨重启保留', async ({ page }) => {
  const external: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('crossref.org')) external.push(request.url())
  })
  await importRis(page)
  await expect(page.locator('.lib-entry').first()).toContainText('仅摘要')
  await expect(page.locator('.lib-entry').last()).toContainText('仅书目')
  await page.locator('.lib-entry').last().getByRole('button', { name: '待筛选' }).click()
  await button(page, '排除').click()
  await expect(button(page, '保存筛选')).toBeDisabled()
  await page.getByLabel('排除理由').fill('研究范围不符')
  await button(page, '保存筛选').click()
  await button(page, '发现文献').click()
  await button(page, 'RIS / BibTeX / Zotero').click()
  await page.getByLabel('书目内容').fill('@article{x,title={跨领域研究},doi={10.0000/rejected}}')
  await button(page, '预览导入').click()
  await expect(page.locator('.lib-options')).toContainText('已在书目')
  await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click()
  await page.getByLabel('文献范围').selectOption('excluded')
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.lib-entry')).toHaveCount(1)
  await expect(page.locator('.lib-entry')).toContainText('研究范围不符')
  await expect(page.locator('.lib-entry input')).toBeDisabled()
  await expect(page.getByRole('button', { name: /对比文献/ })).toBeDisabled()
  expect(external).toEqual([])
})

test('补配 PDF 后从两条已核对结论写入带原文的综述，可一次撤销', async ({ page }) => {
  await importRis(page)
  const library = page.locator('.lib-root')
  const first = page.locator('.lib-entry').first()
  await first.getByRole('button', { name: '待筛选' }).click()
  await button(page, '纳入').click()
  await button(page, '保存筛选').click()
  await first.getByRole('checkbox').check()
  await button(page, '对比文献 · 1').click()
  await expect(page.locator('.lib-table')).toContainText('仅摘要 · 待核对')
  await button(page, '补充全文').click()
  await page.getByLabel('本地 PDF').setInputFiles(pdf)
  await button(page, '确认关联').click()
  await library.getByRole('button', { name: 'Vell 科研工作区', exact: true }).click()
  const reader = page.getByLabel('PDF 阅读器')
  const num = reader.getByLabel('页码', { exact: true })
  await num.fill('7')
  await num.press('Enter')
  await reader.locator('.rd-text span').filter({ hasText: quote }).selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await openComparison(page)
  for (const [field, text] of [
    ['方法', '先明确时间范围。'],
    ['结果', '按筛选标准保留候选。'],
  ]) {
    await library.getByRole('button', { name: '编辑' + field + ' · Vell 科研工作区' }).click()
    const cell = page.getByRole('dialog', { name: '编辑' + field })
    await cell.getByLabel('关联摘录').selectOption({ index: 1 })
    await cell.getByRole('textbox').fill(text)
    await cell.getByLabel('已核对原文').check()
    await cell.getByRole('button', { name: '保存' }).click()
    await library.getByRole('checkbox', { name: '选入综述 · Vell 科研工作区 · ' + field }).check()
  }
  await library.locator('.lib-source .cite').first().click()
  await expect(page.locator('.rd-marks span').first()).toBeInViewport()
  await reader.getByRole('button', { name: /^返回/ }).click()
  await button(page, '综述预览 · 2').click()
  const preview = page.getByRole('dialog', { name: '综述预览' })
  await preview.getByLabel('第 1 段').fill('手工调整后的段落。')
  await button(page, '创建文稿 · 2 段').click()
  const paragraphs = page.locator('.paragraph')
  await expect(paragraphs).toHaveCount(2)
  await expect(paragraphs.first().locator('textarea')).toHaveValue('手工调整后的段落。')
  await expect(paragraphs.locator('.cite')).toHaveCount(2)
  await paragraphs.last().locator('.cite').click()
  await expect(num).toHaveValue('7')
  await expect(page.locator('.rd-marks span').first()).toBeInViewport()
  await reader.getByRole('button', { name: /^返回/ }).click()
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '撤销插入').click()
  await expect(paragraphs.locator('.cite')).toHaveCount(0)
  await paragraphs.first().locator('textarea').fill('现稿正文。')
  await openComparison(page)
  await button(page, '综述预览 · 2').click()
  await expect(preview.getByLabel('第 1 段')).toHaveValue('手工调整后的段落。')
  await button(page, '加入现稿').click()
  await button(page, '追加到现稿 · 2 段').click()
  await expect(paragraphs).toHaveCount(3)
  await button(page, '撤销插入').click()
  await expect(paragraphs).toHaveCount(1)
  await expect(paragraphs.first().locator('textarea')).toHaveValue('现稿正文。')
})
