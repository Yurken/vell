import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const first = '损失为 $L_2$，见式 \\eqref{eq:loss}。'
const formula = '$$x_i^2$$ {#eq:loss}'

async function write(page: Page) {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  await button(page, 'LaTeX').click()
  await expect(page.locator('pre.tex')).toContainText('\\begin{equation}\\label{eq:loss}')
}

async function compare(page: Page, text: string) {
  await button(page, '导入 TeX 修改').click()
  const dialog = page.getByRole('dialog', { name: '导入 TeX 修改' })
  await dialog
    .getByLabel('TeX 文件')
    .setInputFiles({ name: '修改.tex', mimeType: 'application/x-tex', buffer: Buffer.from(text) })
  return dialog
}

test('插入三线表并导出源码，核对外部修改后只采用勾选段落，可撤销和重做', async ({ page }) => {
  await write(page)
  await button(page, '公式与表格').click()
  await button(page, '插入三线表示例').click()
  await expect(page.getByLabel('段落正文')).toHaveCount(3)
  await button(page, 'LaTeX').click()
  await expect(page.locator('pre.tex')).toContainText('\\toprule')
  await button(page, '排版预览').click()
  const downloaded = page.waitForEvent('download')
  await button(page, '导出 TeX 源稿').click()
  const src = await readFile(await (await downloaded).path(), 'utf8')
  expect(src.match(/% vell:block=/g)).toHaveLength(3)
  expect(src).toContain(first)
  expect(src).toContain('\\midrule')
  expect(src).toContain('\\bottomrule')
  await page.keyboard.press('Escape')
  const modified = src.replace('损失为', '误差为').replace('x_i^2', 'x_i^3')
  const dialog = await compare(page, modified)
  await expect(dialog.getByRole('checkbox')).toHaveCount(2)
  await expect(button(page, '应用修改 · 0')).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '第 1 段' }).check()
  await button(page, '应用修改 · 1').click()
  const text = page.getByLabel('段落正文').first()
  await expect(text).toHaveValue(first.replace('损失为', '误差为'))
  await expect(page.getByLabel('段落正文').nth(1)).toHaveValue(formula)
  await button(page, '撤销修改').click()
  await expect(text).toHaveValue(first)
  await button(page, '重做编辑').click()
  await expect(text).toHaveValue(first.replace('损失为', '误差为'))
  await button(page, 'LaTeX').click()
  const stale = await compare(page, modified)
  await expect(stale.getByRole('alert')).toContainText('重新导出')
})

test('拒绝外部命令，取消回写保留原稿，重复编号可直接跳回段落', async ({ page }) => {
  await write(page)
  const src = await page.locator('pre.tex').innerText()
  const dialog = await compare(page, src.replace('损失为', '\\input{external}'))
  await expect(dialog.getByRole('alert')).toContainText('不支持的命令')
  await button(page, '取消').click()
  await compare(page, src.replace('损失为', '误差为'))
  await dialog.getByRole('checkbox').check()
  await button(page, '取消').click()
  await button(page, '正文').click()
  await expect(page.getByLabel('段落正文').first()).toHaveValue(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  await button(page, 'LaTeX').click()
  await expect(page.locator('pre.tex')).not.toContainText('\\label{eq:loss}')
  await button(page, '第 2 段 · 公式编号重复').click()
  await expect(page.getByLabel('段落正文').nth(1)).toBeFocused()
})
