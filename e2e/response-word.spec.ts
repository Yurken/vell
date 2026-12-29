import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const go = (page: Page, title: string) =>
  page.locator('#left .nav').filter({ hasText: title }).first().click()
const reply = (page: Page) => page.getByRole('textbox', { name: '回复草稿', exact: true })
const paragraph = '评测集包含两个领域。'
const second = '请解释样本来源。'
const opinion = '请说明样本划分。'
const unconfirmed = '尚未核对的内部草稿'
const answer = '已补充来源，a < b & c。\n详见附录。'

async function setup(page: Page) {
  await page.goto('/')
  await go(page, '写作')
  await page.getByLabel('段落正文').fill('无关背景段落')
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(paragraph)
  await go(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('评测学报')
  await button(page, '保存投稿').click()
  await button(page, '保存送审稿').click()
  await button(page.getByRole('dialog', { name: '送审稿' }), '关闭').click()
  for (const text of [opinion, second]) {
    await button(page, '添加意见').click()
    await page.getByLabel('审稿意见原文').fill(text)
    await button(page, '保存意见').click()
    await reply(page).fill(text === opinion ? unconfirmed : answer)
  }
  await page.getByLabel('关联段落').selectOption({ index: 2 })
  await button(page, '标记已处理').click()
  await page.getByLabel('筛选意见').selectOption('resolved')
  await page.getByLabel('搜索审稿意见').fill('来源')
  await button(page, '整理回复').click()
  return page.getByRole('dialog', { name: '审稿回复', exact: true })
}

async function word(page: Page, partial: boolean) {
  const download = page.waitForEvent('download')
  await button(page, '导出回复信').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('评测学报-第1轮-回复' + (partial ? '-部分' : '') + '.docx')
  const parts = unzipSync(await readFile(await file.path()))
  const xml = strFromU8(parts['word/document.xml'])
  expect(xml).toContain('评测学报 · 第 1 轮审稿回复')
  expect(xml).toContain('w:val="Heading1"')
  expect(xml).toContain('w:val="Heading2"')
  expect(xml).toContain('a &lt; b &amp; c。')
  expect(xml).toContain('<w:br/>')
  expect(xml).not.toContain('无关背景段落')
  expect(xml).not.toContain(unconfirmed)
  return xml
}

test('Word 仅含已核对内容，定位漏项后返回原筛选并继续核对', async ({ page }) => {
  const dialog = await setup(page)
  const format = dialog.getByLabel('回复信格式')
  const preview = dialog.getByLabel('回复信预览')
  await expect(format).toHaveValue('md')
  await expect(preview).toHaveValue(/## 意见 2/)
  await format.selectOption('docx')
  await expect(button(dialog, '导出回复信')).toBeDisabled()
  await dialog.getByLabel(/只导出已处理/).check()
  const partial = await word(page, true)
  expect(partial).toContain('意见 2')
  expect(partial).not.toContain('意见 1')
  expect(partial).not.toContain(opinion)
  expect(partial).not.toContain(paragraph)
  await dialog.getByLabel('附上关联段落').check()
  await expect(dialog).toContainText('段落取自当前文稿')
  await expect(button(dialog, '导出回复信')).toBeDisabled()
  await expect(preview).toHaveValue(/评测集包含两个领域/)
  await button(dialog, '查看意见 1').click()
  await expect(reply(page)).toBeFocused()
  await expect(reply(page)).toHaveValue(unconfirmed)
  await expect(page.getByLabel('搜索审稿意见')).toHaveValue('')
  await reply(page).fill('训练集和测试集互斥。')
  await button(page, '标记已处理').click()
  await button(page, '返回回复信').click()
  await expect(format).toHaveValue('docx')
  await expect(dialog.getByLabel('附上关联段落')).toBeChecked()
  await expect(dialog.getByLabel(/只导出已处理/)).toHaveCount(0)
  const complete = await word(page, false)
  expect(complete.indexOf('意见 1')).toBeLessThan(complete.indexOf('意见 2'))
  expect(complete).toContain('训练集和测试集互斥。')
  expect(complete).toContain(paragraph)
  await button(dialog, '取消').click()
  await expect(page.getByLabel('搜索审稿意见')).toHaveValue('来源')
  await expect(page.getByLabel('筛选意见')).toHaveValue('resolved')
  await expect(reply(page)).toHaveValue(answer)
  await expect(page.locator('.exchange')).toHaveCount(0)
})

test('归档回复使用冻结段落，桌面导出失败可重试，原意见保持只读', async ({ page }) => {
  const dialog = await setup(page)
  await button(dialog, '取消').click()
  await button(page, '新建返修轮次').click()
  await button(page, '开始下一轮').click()
  await button(page, '打开文稿').click()
  await page.getByLabel('段落正文').last().fill('新一轮修订文本')
  await go(page, '投稿')
  await button(page, '上一轮').click()
  await button(page, '整理回复').click()
  await dialog.getByLabel('回复信格式').selectOption('docx')
  await dialog.getByLabel('附上关联段落').check()
  await expect(dialog).toContainText('段落取自本轮归档记录')
  await button(dialog, '查看意见 1').click()
  await expect(reply(page)).not.toBeEditable()
  await button(page, '返回回复信').click()
  await dialog.getByLabel(/只导出已处理/).check()
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(name: string, data: Uint8Array, options: { headers: Record<string, string> }) {
          sessionStorage.setItem(
            'native-response',
            JSON.stringify({ name, headers: options.headers, signature: Array.from(data.slice(0, 2)) }),
          )
          throw Error('internal export failure')
        },
      },
    })
  })
  await button(dialog, '导出回复信').click()
  await expect(dialog.getByRole('alert')).toContainText('导出失败')
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('native-response')!))).toEqual({
    name: 'export_package',
    headers: { 'x-vell-format': 'docx', 'x-vell-response': 'partial-1' },
    signature: [80, 75],
  })
  await page.evaluate(() => {
    Object.assign(window, { isTauri: false })
  })
  const frozen = await word(page, true)
  expect(frozen).toContain(paragraph)
  expect(frozen).not.toContain('新一轮修订文本')
  await button(dialog, '取消').click()
  await expect(page.getByText('已归档 · 只读')).toBeVisible()
})
