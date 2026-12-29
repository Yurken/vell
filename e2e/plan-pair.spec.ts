import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const plans = (p: Page) => p.getByRole('region', { name: '研究计划' })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const discovery = (p: Page) => dialog(p, '发现文献')
const pair = (p: Page) => dialog(p, '补充全文')
const nav = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()
const claim = '候选范围改变样本构成'
const pdf = resolve('docs/vell-research-plan.pdf')
const title = '筛选标准与偏差'
const source = 'TY  - JOUR\nTI  - ' + title + '\nDO  - 10.7777/method\nER  -'

async function begin(page: Page, copies = false) {
  await page.goto('/')
  if (copies) {
    const bytes = await readFile(pdf)
    await page
      .locator('input[accept*="pdf" i]')
      .first()
      .setInputFiles([
        { name: '同名研究.pdf', mimeType: 'application/pdf', buffer: bytes },
        {
          name: '同名研究.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.concat([bytes, Buffer.from('\n% copy\n')]),
        },
      ])
    await expect(page.locator('.lib-entry')).toHaveCount(2)
  }
  await nav(page, '项目概览')
  for (const text of [claim, '另一个问题']) {
    await button(plans(page), '添加计划').click()
    await page.getByLabel('计划内容').fill(text)
    await button(page, '保存计划').click()
  }
  await plans(page).locator('.relation-list button').filter({ hasText: claim }).click()
  await button(plans(page), '查找依据').click()
  await expect(discovery(page).getByLabel('检索词')).toHaveValue(claim)
}
async function paste(page: Page, text = source) {
  const d = discovery(page)
  await button(d, 'RIS / BibTeX / Zotero').click()
  await d.getByLabel('书目内容').fill(text)
  await button(d, '预览导入').click()
  await expect(d.locator('.lib-choice')).toHaveCount(1)
}
async function evidence(page: Page) {
  const num = page.getByLabel('页码', { exact: true })
  await num.fill('7')
  await num.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准' }).first().selectText()
  await button(page, '更多选区操作').click()
  await button(dialog(page, '处理选区'), '添加到研究计划').click()
  const panel = dialog(page, '关联研究计划')
  await expect(panel.locator('.prose')).toHaveText(claim)
  await panel.getByLabel('证据关系').selectOption('反例')
  await button(panel, '保存并返回计划').click()
  const body = plans(page).locator('.relation-body')
  await expect(body).toContainText(claim)
  await expect(body).toContainText('反例')
  await expect(body.locator('.cite')).toHaveCount(1)
  await expect(plans(page).locator('.relation-list button')).toHaveCount(2)
}

test('假设查找新书目，取消或无效文件不建条目；先加入项目再补全文仍返回原假设', async ({ page }) => {
  await begin(page)
  await paste(page)
  const d = discovery(page)
  await button(d, '补充全文').click()
  await pair(page)
    .getByLabel('本地 PDF')
    .setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('bad') })
  await button(pair(page), '关联并打开').click()
  await expect(pair(page).getByRole('alert')).toContainText('有效的 PDF')
  await button(pair(page), '取消').click()
  await expect(d.getByRole('checkbox', { name: title })).toBeChecked()
  await expect(d).toContainText('可加入 1 条')
  await button(d, '加入项目 · 1').click()
  await expect(d).toContainText('已在书目')
  await button(d, '补充全文').click()
  await pair(page).getByLabel('本地 PDF').setInputFiles(pdf)
  await button(pair(page), '关联并打开').click()
  await evidence(page)
  await expect(plans(page).locator('.relation-body .cite')).toContainText(title)
  await nav(page, '文献库')
  await expect(page.locator('.lib-entry')).toHaveCount(1)
})

test('项目书目不必重新检索，同名 PDF 由用户选取，重复文件要核对后关联', async ({ page }) => {
  await begin(page, true)
  const d = discovery(page)
  await paste(page, 'TY  - JOUR\nTI  - 同名研究\nER  -')
  await button(d, '核对书目').click()
  const chooser = dialog(page, '选择匹配的项目文献')
  await expect(chooser.locator('.list-row')).toHaveCount(2)
  await button(chooser, '关闭').click()
  await button(d, '重新粘贴').click()
  await paste(page)
  await button(d, '加入项目 · 1').click()
  await button(d, '关闭').click()
  await nav(page, '项目概览')
  await button(plans(page), '查找依据').click()
  await button(d, '项目文献').click()
  await d.getByLabel('筛选项目文献').fill('10.7777/method')
  await d.locator('.list-row').filter({ hasText: title }).click()
  const select = pair(page).getByLabel('项目内 PDF')
  await expect(select.locator('option')).toHaveCount(3)
  await pair(page).getByLabel('本地 PDF').setInputFiles(pdf)
  await button(pair(page), '关联并打开').click()
  await expect(pair(page).getByRole('alert')).toContainText('已有相同文件')
  await expect(select).not.toHaveValue('')
  await button(pair(page), '关联并打开').click()
  await evidence(page)
  await nav(page, '文献库')
  await expect(page.locator('.lib-entry')).toHaveCount(2)
  await expect(page.locator('.lib-entry').filter({ hasText: title })).toHaveCount(1)
})

test('Crossref 重试失败后保留上次选择，可直接从新结果配对本地 PDF', async ({ page }) => {
  await begin(page)
  const d = discovery(page)
  await button(d, '联网检索设置').click()
  await page.getByLabel('允许手动联网检索文献').check()
  await button(page, '保存设置').click()
  // Only the search transport is simulated. No external request is made.
  await page.evaluate(() => {
    let count = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string) {
          if (command !== 'search_papers' || count++) throw Error('模拟网络故障')
          return JSON.stringify({ message: { items: [{ title: ['新检索条目'], DOI: '10.7777/online' }] } })
        },
      },
    })
  })
  await button(d, '在 Crossref 检索').click()
  const record = d.getByRole('checkbox', { name: '新检索条目' })
  await record.check()
  await button(d, '在 Crossref 检索').click()
  await expect(d.getByRole('alert')).toContainText('模拟网络故障')
  await expect(record).toBeChecked()
  await page.evaluate(() => Object.assign(window, { isTauri: false, __TAURI_INTERNALS__: undefined }) && true)
  await button(d, '补充全文').click()
  await pair(page).getByLabel('本地 PDF').setInputFiles(pdf)
  await button(pair(page), '关联并打开').click()
  await evidence(page)
  await expect(plans(page).locator('.relation-body .cite')).toContainText('新检索条目')
})
