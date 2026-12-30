import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.locator('#left').getByRole('button', { name: '写作', exact: true }).click()
  await expect(page.getByLabel('段落正文')).toBeVisible()
})

test('左侧切换工作区，顶部没有页签、恢复按钮或新增按钮', async ({ page }) => {
  const sidebar = page.getByRole('navigation', { name: '研究工作' })
  const bar = page.locator('header.top')
  for (const name of ['绘图', '实验', '写作', 'Git 仓库']) {
    const item = sidebar.getByRole('button', { name, exact: true })
    await item.click()
    await expect(item).toHaveAttribute('aria-current', 'page')
    await expect(bar.locator('.tab, .tabs, [draggable=true], [aria-current=page]')).toHaveCount(0)
    await expect(bar.getByRole('button', { name: /打开资料|重新打开关闭的标签|固定标签/ })).toHaveCount(0)
    await expect(bar).not.toContainText(name)
  }
  await bar.getByRole('button', { name: '后退' }).click()
  await expect(page.getByLabel('段落正文')).toBeVisible()
  await bar.getByRole('button', { name: '前进' }).click()
  await expect(sidebar.getByRole('button', { name: 'Git 仓库' })).toHaveAttribute('aria-current', 'page')
})

test('长标题只在停留后展开，滚动、移开或 Escape 会关闭，暗色提示不超出窗口', async ({ page }) => {
  const name = '基于多源证据的科研文献阅读与长文本引文一致性分析'
  await page.getByRole('button', { name: '暗色', exact: true }).click()
  await page.getByLabel('文稿标题', { exact: true }).fill(name)
  const title = page
    .getByRole('navigation', { name: '最近', exact: true })
    .getByRole('button', { name: '打开文稿 · ' + name })
  const hint = page.getByRole('tooltip')
  await title.hover()
  await expect(hint).toHaveCount(0)
  await expect(hint).toHaveText(name)
  await expect(hint).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  const detach = page.locator('.panel-tabs').getByRole('button', { name: '独立窗口' })
  await detach.hover()
  await expect(hint).toHaveText('独立窗口')
  await expect(hint).toBeInViewport({ ratio: 1 })
  await page.mouse.move(20, 260)
  await expect(hint).toHaveCount(0)
  await title.hover()
  await expect(hint).toHaveText(name)
  await page.locator('#left .scroller').dispatchEvent('scroll')
  await expect(hint).toHaveCount(0)
})

test('顶栏的键盘提示随鼠标切换，点击后退可返回项目概览', async ({ page }) => {
  const back = page.locator('header.top').getByRole('button', { name: '后退' })
  await page.keyboard.press('Tab')
  await back.focus()
  const hint = page.getByRole('tooltip')
  await expect(hint).toHaveText('后退')
  await page.locator('.top').getByRole('button', { name: '专注模式' }).hover()
  await expect(hint).toHaveText('专注模式')
  await page.keyboard.press('Escape')
  await expect(hint).toHaveCount(0)
  await back.click()
  await expect(page.locator('#left .nav[aria-current="page"]')).toHaveAccessibleName('项目概览')
})
