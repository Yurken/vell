import { readFile } from 'node:fs/promises'
import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const first = '损失为 $L_2$，见式 \\eqref{eq:loss}。'
const formula = '\\begin{equation}\\label{eq:loss}\nx_i^2\n\\end{equation}'

async function write(page: Page) {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await expect(page.getByRole('article', { name: 'LaTeX 文稿' })).toContainText('\\begin{document}')
  await expect(button(page, '正文')).toHaveCount(0)
  await expect(button(page, 'LaTeX')).toHaveCount(0)
  await expect(button(page, '编译并预览')).toBeVisible()
  await page.getByLabel('段落正文').fill(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(formula)
  await expect(page.locator('.tex-issue')).toHaveCount(0)
}

async function exportSource(page: Page) {
  await button(page, '编译并预览').click()
  const downloaded = page.waitForEvent('download')
  await button(page, '导出 TeX 源稿').click()
  const src = await readFile(await (await downloaded).path(), 'utf8')
  await page.keyboard.press('Escape')
  return src
}

async function compare(page: Page, text: string) {
  await button(page, '写作工具').click()
  await button(page, '导入 TeX 修改').click()
  const dialog = page.getByRole('dialog', { name: '导入 TeX 修改' })
  await dialog
    .getByLabel('TeX 文件')
    .setInputFiles({ name: '修改.tex', mimeType: 'application/x-tex', buffer: Buffer.from(text) })
  return dialog
}

test('插入三线表并导出源码，核对外部修改后只采用勾选段落，可撤销和重做', async ({ page }) => {
  await write(page)
  await button(page, '写作工具').click()
  await button(page, '公式与表格').click()
  await button(page, '插入三线表示例').click()
  await expect(page.getByLabel('段落正文')).toHaveCount(3)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(/\\begin\{tabular\}.*\\toprule/s)
  const src = await exportSource(page)
  expect(src).toContain(formula)
  expect(src.match(/% vell:block=/g)).toHaveLength(3)
  expect(src).toContain(first)
  expect(src).toContain('\\midrule')
  expect(src).toContain('\\bottomrule')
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
  const stale = await compare(page, modified)
  await expect(stale.getByRole('alert')).toContainText('重新导出')
})

test('拒绝外部命令，取消回写保留原稿，重复编号可直接跳回段落', async ({ page }) => {
  await write(page)
  const src = await exportSource(page)
  const dialog = await compare(page, src.replace('损失为', '\\input{external}'))
  await expect(dialog.getByRole('alert')).toContainText('不支持的命令')
  await button(page, '取消').click()
  await page.keyboard.press('Escape')
  await compare(page, src.replace('损失为', '误差为'))
  await dialog.getByRole('checkbox').check()
  await button(page, '取消').click()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('段落正文').first()).toHaveValue(first)
  await button(page, '段落').click()
  await page.getByLabel('段落正文').last().fill(formula)
  expect(await exportSource(page)).not.toContain('\\label{eq:loss}')
  await button(page, '第 2 段 · 公式编号重复').click()
  await expect(page.getByLabel('段落正文').nth(1)).toBeFocused()
})

test('单一 LaTeX 工作区在暗色窄窗支持键盘编译、失败重试和关闭', async ({ page }) => {
  await write(page)
  await page.screenshot({ path: test.info().outputPath('writing-light.png') })
  await button(page, '导出文稿').click()
  await expect(page.getByRole('dialog')).not.toContainText('Markdown')
  await expect(button(page, 'LaTeX（含参考文献）')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 780, height: 600 })
  await expect(page.locator('.writebar')).toBeInViewport()
  const compile = button(page, '编译并预览')
  await expect(compile).toBeInViewport({ ratio: 1 })
  await expect(compile).toHaveText('')
  await expect(compile.locator('svg')).toBeVisible()
  await compile.hover()
  await expect(page.getByRole('tooltip')).toHaveText('编译并预览')
  await page.mouse.move(1, 1)
  await expect
    .poll(() => page.locator('.writebar').evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath('writing-dark.png') })
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(cmd: string) {
          if (cmd !== 'compile_draft') throw Error('未预期的调用')
          const tries = Number(document.body.dataset.tries ?? 0) + 1
          document.body.dataset.tries = String(tries)
          throw '第 ' + tries + ' 次编译失败，请检查 TeX Live。'
        },
      },
    })
  })
  await compile.press('Enter')
  await expect(page.getByRole('alert')).toContainText('第 1 次编译失败')
  await button(page, '重试编译').click()
  await expect(page.getByRole('alert')).toContainText('第 2 次编译失败')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByLabel('段落正文').last()).toHaveValue(formula)
})
