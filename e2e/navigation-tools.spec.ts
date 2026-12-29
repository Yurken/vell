import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })

test('侧栏快捷入口可独立隐藏，文稿可就地校验、预览幻灯片和搜索工具', async ({ page }) => {
  await page.goto('/')
  const left = page.locator('#left')
  const main = left.getByRole('navigation', { name: '研究工作' })
  const shortcuts = left.getByRole('navigation', { name: '快捷入口' })
  await expect(main.getByRole('button')).toHaveCount(7)
  await expect(shortcuts.getByRole('button')).toHaveText(['证据关系', '工具'])
  await button(shortcuts, '证据关系').click()
  await expect(button(shortcuts, '证据关系')).toHaveAttribute('aria-current', 'page')
  await button(main, '写作').click()
  const body = page.getByLabel('段落正文', { exact: true })
  await body.fill('保留这段尚未定稿的文字')
  await button(left, '设置').click()
  const preferences = dialog(page, '设置')
  await button(preferences, '侧栏').click()
  for (const name of ['工具', '证据关系']) {
    await preferences.getByRole('checkbox', { name, exact: true }).uncheck()
  }
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(body).toHaveValue('保留这段尚未定稿的文字')
  await expect(shortcuts).toHaveCount(0)
  for (const name of ['文稿校验', '生成 PPT']) {
    await button(page.locator('.top'), name).click()
    await expect(dialog(page, name)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(button(main, '写作')).toHaveAttribute('aria-current', 'page')
    await expect(body).toHaveValue('保留这段尚未定稿的文字')
  }
  await page.keyboard.press('Control+k')
  const search = dialog(page, '搜索项目').getByRole('searchbox')
  await search.fill('Markdown 整理')
  await search.press('Enter')
  await expect(dialog(page, 'Markdown 整理')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(body).toHaveValue('保留这段尚未定稿的文字')
})

test('阅读与投稿的就地入口不自动带出正文和检索词，关闭后保留原页', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(resolve('docs/vell-research-plan.pdf'))
  const firstPage = page.locator('.rd-sheet[data-page="1"] canvas')
  await expect(firstPage).toBeVisible()
  await button(page.locator('.top'), '学术翻译').click()
  await expect(dialog(page, '学术翻译').getByLabel('原文', { exact: true })).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(firstPage).toBeVisible()
  const submission = button(page.locator('#left'), '投稿')
  await submission.click()
  await button(page.locator('.top'), '刊会查询').click()
  await expect(dialog(page, '刊会查询').getByLabel('关键词')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(submission).toHaveAttribute('aria-current', 'page')
  await expect(button(page, '刊会目录')).toBeVisible()
})
