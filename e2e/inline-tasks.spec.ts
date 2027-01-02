import { expect, test, type Locator, type Page } from '@playwright/test'
import { textPaper } from './textPaper'

const button = (scope: Page | Locator, name: string) => scope.getByRole('button', { name, exact: true })
const modals = (page: Page) => page.locator('dialog[open], [aria-modal=true]')
const task = (page: Page) => page.locator('#middle > .task-slot > .task-panel:visible')

async function separate(source: Locator, panel: Locator) {
  await expect(source).toBeInViewport()
  await expect(panel).toBeInViewport()
  const a = (await source.boundingBox())!
  const b = (await panel.boundingBox())!
  expect(a.height).toBeGreaterThan(90)
  expect(b.height).toBeGreaterThan(30)
  expect(b.y + b.height <= a.y + 1 || a.x + a.width <= b.x + 1).toBeTruthy()
  expect(
    await panel.locator('.task-body').evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1)
}

test('项目标题就地改名，Esc 取消，回车提交。删除普通笔记可就地撤销', async ({ page }) => {
  await page.goto('/')
  const edit = button(page, '重命名项目')
  await edit.press('Enter')
  const field = page.getByRole('form', { name: '重命名项目' }).getByLabel('新名称')
  await expect(field).toBeFocused()
  await field.fill('不保留')
  await field.press('Escape')
  await expect(edit).toBeFocused()
  await expect(page.locator('.home h1')).toHaveText('我的研究')
  await edit.click()
  await expect(field).toHaveValue('我的研究')
  await field.fill('向量空间与范数')
  await field.press('Enter')
  await expect(edit).toBeFocused()
  await expect(page.locator('.home h1')).toHaveText('向量空间与范数')
  await button(page, '新建笔记').click()
  await page.getByLabel('笔记标题').fill('有限维的假设')
  await button(page.locator('.nt-root .page-actions'), '删除笔记').click()
  await expect(modals(page)).toHaveCount(0)
  await button(page, '撤销删除').click()
  await expect(page.getByLabel('笔记标题')).toHaveValue('有限维的假设')
  await expect(task(page)).toHaveCount(0)
})

test('表单与原页面并排显示，切换页面前保护草稿，取消离开后恢复输入焦点', async ({ page }, info) => {
  await page.setViewportSize({ width: 1640, height: 900 })
  await page.goto('/')
  const nav = page.locator('#left')
  await button(nav, '实验').click()
  await button(page, '记录实验').click()
  const field = page.getByLabel('实验名称')
  await field.fill('第三次对照')
  await expect(modals(page)).toHaveCount(0)
  await separate(page.locator('#middle > .scroller'), task(page))
  await info.attach('实验编辑', { body: await page.screenshot(), contentType: 'image/png' })
  await button(nav, '笔记').click()
  await expect(modals(page)).toHaveCount(1)
  await button(page, '继续编辑').click()
  await expect(field).toBeFocused()
  await expect(field).toHaveValue('第三次对照')
  await button(page, '保存记录').click()
  await expect(task(page)).toHaveCount(0)
  await expect(page.locator('#middle')).toContainText('第三次对照')
})

test('设置在主页上方占用实际高度，子页面可点击，收起后还原主页', async ({ page }) => {
  await page.goto('/')
  const home = page.locator('#middle > .scroller')
  await expect(home).toBeVisible()
  const before = (await home.boundingBox())!
  await button(page, '设置').click()
  await separate(home, task(page))
  await button(task(page), '模型与用量').click()
  await expect(task(page)).toHaveAccessibleName('模型设置')
  await separate(home, task(page))
  await page.keyboard.press('Escape')
  await expect(task(page)).toHaveCount(0)
  await expect(home).toHaveJSProperty('offsetHeight', Math.round(before.height))
})

for (const narrow of [false, true]) {
  test(
    '阅读与检索共用工作区，选区操作不覆盖 PDF · ' + (narrow ? '暗色窄窗' : '亮色宽窗'),
    async ({ page }, info) => {
      await page.goto('/')
      await button(page, narrow ? '暗色' : '亮色').click()
      if (narrow) await page.setViewportSize({ width: 410, height: 690 })
      const excerpt = 'Every norm on V is continuous.'
      await page
        .locator('input[accept*="pdf" i]')
        .setInputFiles(textPaper('Norms.pdf', [[excerpt], ['Proof.']]))
      const reader = page.locator('#middle > .rd-root')
      await reader.locator('.rd-text span').filter({ hasText: excerpt }).selectText()
      await expect(page.locator('.workspace-status')).not.toContainText('已导入 1 篇文献')
      const bar = reader.getByRole('group', { name: '选区操作' })
      // WebKit rounds the intersection to device pixels at fractional column widths.
      await expect(bar).toBeInViewport({ ratio: 0.999 })
      const pane = reader.locator('.rd-viewport')
      const pos = (await pane.boundingBox())!
      const controls = (await bar.boundingBox())!
      expect(controls.y).toBeGreaterThanOrEqual(pos.y + pos.height - 1)
      expect(controls.y + controls.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1)
      await info.attach('选区操作', { body: await page.screenshot(), contentType: 'image/png' })
      await page.keyboard.press('Escape')
      await page.keyboard.press('Control+k')
      const search = page.getByLabel('搜索项目内容')
      await expect(search).toBeFocused()
      await search.fill('Norms')
      await expect(modals(page)).toHaveCount(0)
      await separate(reader, task(page))
      const number = reader.locator('.rd-pagenum')
      await number.fill('2')
      await number.press('Enter')
      await expect(number).toHaveValue('2')
      await expect(search).toHaveValue('Norms')
      await info.attach('检索与阅读', { body: await page.screenshot(), contentType: 'image/png' })
      await search.press('Escape')
      await expect(task(page)).toHaveCount(0)
      await expect(number).toHaveValue('2')
    },
  )
}

test('阅读区变宽或变窄后保留反向选中的 PDF 原文与就地操作', async ({ page }) => {
  await page.goto('/')
  const excerpt = 'Every norm on V is continuous.'
  await page.locator('input[accept*="pdf" i]').setInputFiles(textPaper('Norms.pdf', [[excerpt]]))
  const text = page.locator('.rd-text span').filter({ hasText: excerpt })
  await text.evaluate((span) => {
    const node = span.firstChild!
    window.getSelection()!.setBaseAndExtent(node, 15, node, 6)
  })
  const bar = page.getByRole('group', { name: '选区操作' })
  await expect(bar).toBeVisible()
  for (const width of [1200, 1640]) {
    const layer = await text.elementHandle()
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => layer!.evaluate((node) => node.isConnected)).toBe(false)
    expect(
      await page.evaluate(() => {
        const s = getSelection()!
        return [s.toString(), s.anchorOffset, s.focusOffset]
      }),
    ).toEqual([excerpt.slice(6, 15), 15, 6])
    await expect(bar).toBeInViewport()
  }
})
