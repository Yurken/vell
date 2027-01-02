import { test, expect, type Page } from '@playwright/test'
import { expectNote, fillNote } from './noteEditor'
import { resolve } from 'node:path'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const side = (page: Page, item: string) =>
  page.locator('#left .nav').filter({ hasText: item }).first().click()
const item = (page: Page, title: string) => page.locator('.nt-item').filter({ hasText: title })
const links = (page: Page) => page.locator('.nt-links')
const save = async (page: Page) => expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
const remove = (page: Page) =>
  page.locator('.nt-root .page-actions').getByRole('button', { name: '删除笔记', exact: true }).click()
const confirm = (page: Page) =>
  page.getByRole('dialog', { name: '删除笔记？' }).getByRole('button', { name: '删除笔记' }).click()
const markdown = (name: string, text: string) => ({
  name: name + '.md',
  mimeType: 'text/markdown',
  buffer: Buffer.from(text),
})
test('保存版本、恢复草稿和重启后仍能定位唯一目标，删除后不会误连同名笔记', async ({ page }) => {
  await page.goto('/')
  await side(page, '笔记')
  await page
    .getByLabel('Markdown 文件')
    .setInputFiles([markdown('index', '# 目录\n[[证据]]'), markdown('a', '# 证据\n确认方法')])
  await links(page).getByText('证据').click()
  await button(page, '笔记版本').click()
  await page.getByLabel('版本名称').fill('核对前')
  await button(page, '保存版本').click()
  await fillNote(page, '# 核对后\n重要修改')
  await page.getByLabel('Markdown 文件').setInputFiles(markdown('b', '# 证据\n同名记录'))
  await item(page, '目录').click()
  await links(page).getByText('证据').click()
  await expectNote(page, /重要修改/)
  await page.locator('.nt-editor').getByRole('button', { name: '用于文稿' }).click()
  await button(page, '插入段落').click()
  await page.locator('.paragraph .block-note').click()
  await remove(page)
  const impact = page.getByRole('dialog', { name: '删除笔记？' })
  await expect(impact).toContainText('目录')
  await expect(impact).toContainText('第 1 段')
  await confirm(page)
  await side(page, '写作')
  await expect(page.locator('.paragraph')).toContainText('关联笔记已删除')
  await side(page, '笔记')
  await item(page, '目录').click()
  await save(page)
  await page.reload()
  await links(page).getByText('证据 · 已删除').click()
  await expect(page.getByLabel('笔记预览')).toContainText('重要修改')
  await button(page, '恢复笔记').click()
  await expectNote(page, '# 核对后\n重要修改')
  await button(page, '笔记版本').click()
  await page.getByText('核对前', { exact: true }).click()
  await expect(page.getByLabel('版本预览')).toContainText('确认方法')
  await button(page, '恢复此版本').click()
  await expectNote(page, '# 证据\n确认方法')
  await save(page)
  await page.reload()
  await button(page, '笔记版本').click()
  await expect(page.getByLabel('版本预览')).toContainText('重要修改')
  await button(page, '恢复此版本').click()
  await side(page, '写作')
  await expect(page.locator('.paragraph .block-note')).toContainText('核对后')
  await page.locator('.paragraph .block-note').click()
  await expectNote(page, /重要修改/)
})

test('多选笔记依勾选顺序入稿，原始引文与笔记链接独立定位', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(resolve('docs/vell-research-plan.pdf'))
  const num = page.locator('.rd-pagenum')
  for (const [n, quote] of [
    [7, '按需询问时间范围或筛选标准，'],
    [8, '为什么选这个参数？'],
  ] as const) {
    await num.fill(String(n))
    await num.press('Enter')
    // The next text layer can be preloaded before the page jump finishes.
    // Scrolling after selectText dismisses the reader's selection toolbar.
    const sheet = page.locator(`.rd-sheet[data-page="${n}"]`)
    await expect(sheet).toHaveAttribute('aria-current', 'page')
    const text = sheet.locator('.rd-text span').filter({ hasText: quote }).first()
    await text.scrollIntoViewIfNeeded()
    await expect(text).toBeInViewport()
    await text.selectText()
    await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  }
  await side(page, '笔记')
  await item(page, '按需询问').click()
  await fillNote(page, '# 时间范围\n第一段')
  await item(page, '为什么选').click()
  await fillNote(page, '# 参数\n第二段')
  await button(page, '多选笔记').click()
  await page.getByLabel('选择笔记 · 时间范围').check()
  await page.getByLabel('选择笔记 · 参数').check()
  await button(page, '用于文稿 · 2').click()
  await expect(page.getByLabel('第 1 段预览')).toHaveValue(/第一段/)
  await expect(page.getByLabel('第 2 段预览')).toHaveValue(/第二段/)
  await button(page, '插入 2 个段落').click()
  const sources = page.locator('.paragraph .cite')
  await expect(sources).toHaveCount(2)
  await expect(sources.first()).toContainText('第 7 页')
  await expect(sources.last()).toContainText('第 8 页')
  await sources.last().click()
  await expect(num).toHaveValue('8')
  await expect(page.locator('.rd-marks span').first()).toBeVisible()
  await button(page, '返回文稿').click()
  await page.locator('.paragraph .block-note').first().click()
  await expectNote(page, /第一段/)
  await side(page, '写作')
  await button(page, '撤销插入').click()
  await expect(sources).toHaveCount(0)
  await expect(page.locator('.paragraph .block-note')).toHaveCount(0)
})

test('已有未决同名链接在删除后仍需确认，草稿和最后一条笔记都可恢复', async ({ page }) => {
  await page.goto('/')
  await side(page, '笔记')
  await page
    .getByLabel('Markdown 文件')
    .setInputFiles([
      markdown('目录', '# 目录\n[[主题]]'),
      markdown('A', '# 主题\n第一个'),
      markdown('B', '# 主题\n第二个'),
    ])
  await item(page, '第一个').click()
  await remove(page)
  await confirm(page)
  await item(page, '目录').click()
  await links(page).getByText('主题 · 待选择').click()
  await page
    .getByRole('region', { name: '选择同名笔记' })
    .getByText(/第二个/)
    .click()
  await fillNote(page, '# 改名\n第二个')
  await button(page, '笔记版本').click()
  await expect(page.getByText('自动草稿')).toBeVisible()
  await button(page, '恢复此版本').click()
  await expectNote(page, '# 主题\n第二个')
  await remove(page)
  await confirm(page)
  await remove(page)
  await expect(button(page, '撤销删除')).toBeVisible()
  await expect(page.locator('.nt-list')).toHaveCount(0)
  await button(page, '已删除笔记').click()
  await button(page, '恢复笔记').click()
  await expect(page.locator('.nt-item')).toHaveCount(1)
})
