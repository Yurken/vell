import { expect, test, type Page } from '@playwright/test'

const nav = (page: Page, name: string) =>
  page.locator('#left').getByRole('button', { name, exact: true }).click()

test('文献库在窄窗保留一行图标、键盘触发和禁用提示', async ({ page }) => {
  await page.goto('/')
  await nav(page, '文献库')
  await page.setViewportSize({ width: 780, height: 580 })
  const controls = page.getByRole('group', { name: '文献库操作' })
  const pdf = controls.getByRole('button', { name: '导入 PDF' })
  const hint = page.getByRole('tooltip')
  const disabled = page.getByRole('button', { name: '对比文献', exact: true })
  await expect(disabled).toBeDisabled()
  await disabled.hover()
  await expect(hint).toHaveText('对比文献')
  await pdf.hover()
  await expect(hint).toHaveText('导入 PDF')
  await expect(hint).toBeInViewport({ ratio: 1 })
  await expect(controls.getByRole('button')).toHaveCount(4)
  const title = await page.getByRole('heading', { level: 1, name: '文献库' }).boundingBox()
  const icon = await pdf.boundingBox()
  expect(Math.abs(title!.y - icon!.y)).toBeLessThan(4)
  const chooser = page.waitForEvent('filechooser')
  await pdf.press('Enter')
  expect((await chooser).isMultiple()).toBe(true)
  await expect(hint).toHaveCount(0)
  await controls.getByRole('button', { name: '发现文献' }).press('Space')
  await expect(page.getByRole('dialog', { name: '发现文献' })).toBeVisible()
})

test('各科研页面标题旁的操作只显示图标，保留功能名称和统一提示', async ({ page }) => {
  await page.goto('/')
  await nav(page, '暗色')
  for (const [name, labels] of Object.entries({
    文献库: ['全库文献', '发现文献', '导入文件夹', '导入 PDF'],
    笔记: ['搜索笔记', '导入 Markdown', '新建笔记'],
    研究计划: ['检索文献', '请 Vell 分析', '日程', '添加计划'],
    实验: ['代码快照', '粘贴实验表格', '导入日志', '记录实验'],
    投稿: ['刊会目录', '新建投稿'],
    证据关系: ['列表', '关系图', '时间线'],
  })) {
    const plan = name === '研究计划'
    await nav(page, plan ? '项目概览' : name)
    const scope = plan ? page.getByRole('region', { name }) : page
    if (plan) await expect(scope.getByRole('heading', { name, level: 2 })).toBeVisible()
    const controls = scope.getByRole('group', { name: name + '操作' })
    const buttons = controls.getByRole('button')
    await expect(buttons).toHaveText(labels.map(() => ''))
    await expect(controls.locator('button > svg')).toHaveCount(labels.length)
    await expect(controls.locator('button[title]')).toHaveCount(0)
    for (const [index, label] of labels.entries())
      await expect(buttons.nth(index)).toHaveAccessibleName(label)
  }
  await page.getByRole('button', { name: '时间线', exact: true }).click()
  await expect(page.getByRole('button', { name: '时间线', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('窄窗阅读时翻页与缩放透明悬浮在右下角，摘录、引用和标注保留在顶栏', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  await page.setViewportSize({ width: 900, height: 600 })
  const controls = page.getByRole('group', { name: '翻页与缩放' })
  await expect(controls).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(controls.getByLabel('页码', { exact: true })).toBeInViewport()
  for (const name of ['上一页', '下一页', '双页阅读', '缩小', '放大']) {
    await expect(controls.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
  }
  const pane = (await page.locator('.rd-pane').boundingBox())!
  const bar = (await controls.boundingBox())!
  const right = pane.x + pane.width - (bar.x + bar.width)
  const bottom = pane.y + pane.height - (bar.y + bar.height)
  for (const inset of [right, bottom]) {
    expect(inset).toBeGreaterThanOrEqual(0)
    expect(inset).toBeLessThanOrEqual(24)
  }
  const zoomIn = controls.getByRole('button', { name: '放大', exact: true })
  await zoomIn.hover()
  await expect(zoomIn).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const reader = page.locator('.rd-toolbar')
  await expect(reader.getByRole('button', { name: '摘录到笔记' })).toBeInViewport({ ratio: 1 })
  await expect(reader.getByRole('button', { name: '引用原文' })).toHaveText('')
  await reader.getByRole('button', { name: '标注工具' }).click()
  const shapes = page.getByRole('group', { name: '标注形状' })
  await expect(shapes.locator('button > svg')).toHaveCount(3)
  await expect(shapes).toHaveText('')
  await expect(page.locator('.rd-tools').getByRole('button', { name: '图表目录' })).toHaveText('')
})
