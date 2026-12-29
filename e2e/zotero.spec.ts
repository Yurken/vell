import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { button, project } from './assistantFixture'
import { drop } from './dropFile'

const records = JSON.stringify([
  {
    type: 'paper-conference',
    title: '核对结果',
    'citation-key': 'Lin24',
    author: [{ family: 'Lin', given: 'J.' }],
    issued: { 'date-parts': [[2024, 4]] },
    'container-title': 'ICML',
    page: '13–25',
    DOI: '10.5555/one',
    file: '/Users/private/test.pdf',
    attachments: [{ path: 'C:\\private\\one.pdf' }],
  },
  {
    type: 'article-journal',
    title: '复核数据',
    'citation-key': 'Review25',
    issued: { 'date-parts': [[2025]] },
    volume: '35',
    DOI: '10.5555/two',
  },
])
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const pdf = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/pdf', buffer })

test('Zotero 书目拖入后先预览，批量匹配只导入确认过的 PDF', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('保留现有文字')
  await drop(page, 'zotero.json', records)
  const outer = dialog(page, '导入书目')
  await expect(outer).toContainText('核对结果')
  await expect(outer).not.toContainText('private')
  await button(page, '匹配 PDF').click()
  const modal = dialog(page, '匹配 PDF')
  const good = await readFile('docs/vell-research-plan.pdf')
  await modal
    .getByLabel('多份 PDF')
    .setInputFiles([pdf('Lin24.pdf', good), pdf('复核数据.pdf', Buffer.from('bad'))])
  await expect(modal.getByRole('checkbox')).toHaveCount(2)
  await expect(button(page, '确认关联 · 0')).toBeDisabled()
  await button(page, '全选匹配项').click()
  await button(page, '确认关联 · 2').click()
  await expect(modal.getByRole('alert')).toContainText('有效的 PDF')
  expect((await project(page)).papers).toHaveLength(0)
  await modal.getByRole('checkbox', { name: /复核数据/ }).uncheck()
  await button(page, '确认关联 · 1').click()
  await expect(modal).toHaveCount(0)
  await expect(outer).toContainText('已有全文')
  await button(page, '加入项目 · 1').click()
  const saved = await project(page)
  expect(saved.papers).toHaveLength(1)
  expect(saved.papers[0]).toMatchObject({
    bibKey: 'Lin24',
    bib: { type: 'inproceedings', fields: { pages: '13–25', booktitle: 'ICML' } },
  })
  expect(saved.candidates?.[0].bib).toMatchObject({ type: 'article', fields: { volume: '35' } })
  expect(JSON.stringify(saved)).not.toContain('private')
  await button(page, '后退').click()
  await expect(page.getByLabel('段落正文')).toHaveValue('保留现有文字')
})

test('从文献库导入 CSL 时拒绝普通 JSON，取消目录预览不写项目', async ({ page }) => {
  await page.goto('/')
  await page.locator('#left .nav').filter({ hasText: '文献库' }).first().click()
  await button(page, '发现文献').click()
  await button(page, 'RIS / BibTeX / Zotero').click()
  const file = (text: string) => ({
    name: 'zotero.json',
    mimeType: 'application/json',
    buffer: Buffer.from(text),
  })
  await page.getByLabel('导入书目', { exact: true }).setInputFiles(file('{"version":1}'))
  await expect(dialog(page, '发现文献').getByRole('alert')).toContainText('CSL JSON')
  await page.getByLabel('导入书目', { exact: true }).setInputFiles(file(records))
  await button(page, '匹配 PDF').click()
  const modal = dialog(page, '匹配 PDF')
  await modal.getByLabel('多份 PDF').setInputFiles([pdf('Lin24.pdf', Buffer.from('unused'))])
  await expect(modal.getByRole('checkbox')).not.toBeChecked()
  await modal.getByRole('button', { name: '取消', exact: true }).click()
  await expect(button(page, '加入项目 · 2')).toBeEnabled()
  await dialog(page, '发现文献').getByRole('button', { name: '关闭', exact: true }).click()
  expect((await project(page)).papers).toHaveLength(0)
})
