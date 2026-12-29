import { expect, test, type Page, type Locator } from '@playwright/test'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const entries = (page: Page) => page.locator('.lib-entry')
const library = (page: Page) => page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
const doi = '10.1234/sample-v1'
function file(name: string, revision: string) {
  const stream =
    'BT /F1 16 Tf 20 370 Td (Anchored evidence ' + revision + ') Tj 0 -30 Td (DOI: ' + doi + ') Tj ET\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /MediaBox [0 0 350 410] /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Title (Offline article) /Author (Grace Lee) /Journal (Journal of Examples) /Year (2023) >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [i, body] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += i + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 7\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

async function importFile(page: Page, name: string, revision: string) {
  await page.locator('input[type=file][accept*="pdf" i]').setInputFiles(file(name, revision))
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence ' + revision)
}

async function recognize(page: Page, row: Locator, expectOriginal?: string) {
  await row.getByRole('button', { name: '编辑文献信息' }).click()
  if (expectOriginal) await page.getByLabel('作者', { exact: true }).fill(expectOriginal)
  await button(page, '离线识别书目').click()
  const preview = page.getByRole('dialog', { name: '离线识别书目' })
  await expect(preview).toContainText('Grace Lee')
  await expect(preview).toContainText('第 1 页')
  await expect(preview).toContainText(doi)
  if (expectOriginal) await expect(preview.getByRole('checkbox', { name: /作者/ })).not.toBeChecked()
  await button(page, '填入选中字段').click()
  await expect(page.getByLabel('DOI', { exact: true })).toHaveValue(doi)
  await expect(page.getByLabel('作者', { exact: true })).toHaveValue(expectOriginal || 'Grace Lee')
  await expect(page.getByLabel('期刊或会议')).toHaveValue('Journal of Examples')
  await button(page, '保存').click()
}

test('离线识别可取消，逐字段合并后保留筛选记录和原 PDF 摘录', async ({ page }) => {
  const external: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://')) external.push(request.url())
  })
  await page.goto('/')
  await library(page)
  await button(page, '发现文献').click()
  await button(page, 'RIS / BibTeX').click()
  await page
    .getByLabel('书目内容')
    .fill('@article{x,title={Curated Title},author={Lin},year={2024},journal={Journal A},doi={' + doi + '}}')
  await button(page, '预览导入').click()
  await button(page, '加入项目 · 1').click()
  await expect(entries(page)).toContainText('Journal A')
  await button(page, '待筛选').click()
  await button(page, '排除').click()
  await page.getByLabel('排除理由').fill('原书目缺少全文')
  await button(page, '保存筛选').click()
  await importFile(page, 'source.pdf', 'first')
  await page.locator('.rd-text span').filter({ hasText: 'Anchored evidence' }).selectText()
  await page.locator('.rd-popup').getByText('摘录', { exact: true }).click()
  await library(page)
  const row = entries(page).last()
  await row.getByRole('button', { name: '编辑文献信息' }).click()
  await button(page, '离线识别书目').click()
  await button(page, '填入选中字段').click()
  await button(page, '取消').click()
  await button(page, '放弃更改').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row).not.toContainText(doi)
  await recognize(page, row, 'Edited Author')
  await row.getByText('待筛选').click()
  await button(page, '纳入').click()
  await page.getByLabel('纳入理由（可选）').fill('有完整原文')
  await button(page, '保存筛选').click()
  await button(page, '文献查重').click()
  await page.locator('.lib-duplicates .list-row').first().click()
  await expect(button(page, '确认合并')).toBeDisabled()
  await page.getByRole('radio', { name: '作者 · 第 2 条' }).check()
  await page.getByRole('radio', { name: '筛选 · 第 2 条' }).check()
  await button(page, '确认合并').click()
  await expect(entries(page)).toHaveCount(1)
  await expect(row).toContainText('Curated Title')
  await expect(row).toContainText('Edited Author')
  await expect(row).toContainText('Journal A')
  await expect(row).toContainText('有完整原文')
  await row.getByRole('button', { name: '已纳入' }).click()
  await page.getByText(/筛选记录 · 1/).click()
  await expect(page.getByRole('dialog')).toContainText('原书目缺少全文')
  await button(page, '取消').click()
  await row.locator('summary').filter({ hasText: '摘录' }).click()
  await row.locator('.cite').click()
  await expect(page.locator('.rd-text')).toContainText('Anchored evidence first')
  await expect(page.locator('.rd-marks span').first()).toBeVisible()
  expect(external).toEqual([])
})

test('不同 PDF 只允许关联版本，重启后双向打开各自原文', async ({ page }) => {
  await page.goto('/')
  for (const revision of ['first', 'second']) {
    await importFile(page, revision + '.pdf', revision)
    await library(page)
    await recognize(page, entries(page).first())
  }
  await button(page, '文献查重').click()
  await page.locator('.lib-duplicates .list-row').first().click()
  await expect(button(page, '确认合并')).toHaveCount(0)
  await button(page, '关联版本').click()
  await expect(entries(page)).toHaveCount(2)
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  await page.reload()
  for (const [i, peer] of ['first', 'second'].entries()) {
    const row = entries(page).nth(i)
    await row.getByText('相关版本 · 1').click()
    await row.locator('.lib-peer').click()
    await expect(page.locator('.rd-text')).toContainText('Anchored evidence ' + peer)
    await library(page)
  }
  await button(page, '文献查重').click()
  await button(page, '管理 PDF 版本').click()
  await button(page, '解除关联').click()
  await expect(page.locator('.lib-peer')).toHaveCount(0)
  await expect(entries(page)).toHaveCount(2)
})

test('重复导入的书目须核对后才补入刊会并保留原筛选', async ({ page }) => {
  await page.goto('/')
  await library(page)
  async function preview(text: string) {
    await button(page, '发现文献').click()
    await button(page, 'RIS / BibTeX').click()
    await page.getByLabel('书目内容').fill(text)
    await button(page, '预览导入').click()
  }
  await preview('@article{key,title={Original},year={2023},doi={' + doi + '}}')
  await button(page, '加入项目 · 1').click()
  await button(page, '待筛选').click()
  await button(page, '排除').click()
  await page.getByLabel('排除理由').fill('不满足纳入条件')
  await button(page, '保存筛选').click()
  await preview('@article{key,title={Other},year={2024},journal={Updated},doi={' + doi + '}}')
  await expect(page.locator('.lib-choice input')).toBeDisabled()
  await expect(entries(page)).not.toContainText('Updated')
  await button(page, '核对字段').click()
  await button(page, '确认合并').click()
  await button(page, '关闭').click()
  await expect(entries(page)).toHaveCount(1)
  await expect(entries(page)).toContainText('Original')
  await expect(entries(page)).toContainText('Updated')
  await expect(entries(page)).toContainText('2023')
  await expect(entries(page)).toContainText('不满足纳入条件')
})
