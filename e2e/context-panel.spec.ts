import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import { button, question, send, setup } from './assistantFixture'
import { expectNote } from './noteEditor'
import { openComparison } from './openComparison'

const go = (page: Page, name: string) =>
  page.locator('#left').getByRole('button', { name, exact: true }).click()
const panel = (page: Page, name: string) =>
  page.locator('#right .panel-tabs').getByRole('button', { name, exact: true })
const tabs = (page: Page) => page.locator('#right .panel-tabs > button[aria-pressed]')

test('切换研究页面时更新右栏功能，保留 Vell 对话和输入', async ({ page }) => {
  await setup(page)
  await send(page, '整理研究目标')
  const reply = page.locator('#right .exchange').getByText('合成回复 1', { exact: true })
  await expect(reply).toBeVisible()
  const draft = '继续核对实验方法'
  await question(page).fill(draft)
  await expect(tabs(page)).toHaveText(['Vell', '最近', '摘录'])
  await panel(page, '最近').press('Enter')
  await expect(panel(page, '最近')).toHaveAttribute('aria-pressed', 'true')
  for (const [name, first, second] of [
    ['文献库', '待筛', '研读'],
    ['笔记', '摘录', '关联'],
    ['思维导图', '分支', '任务'],
    ['实验', '计划', '结果'],
    ['绘图', '图表', '指标'],
    ['写作', '章节', '来源'],
    ['投稿', '清单', '意见'],
    ['证据关系', '原文', '引用'],
  ]) {
    await go(page, name)
    await expect(tabs(page)).toHaveText(['Vell', first, second])
    await expect(panel(page, 'Vell')).toHaveAttribute('aria-pressed', 'true')
    await expect(question(page)).toHaveValue(draft)
    await expect(reply).toBeVisible()
  }
  await go(page, '项目概览')
  await panel(page, '摘录').click()
  await go(page, '笔记')
  await expect(panel(page, '摘录')).toHaveAttribute('aria-pressed', 'true')
  await go(page, '写作')
  await expect(question(page)).toHaveValue(draft)
  await expect(reply).toBeVisible()
})

test('PDF 标注按页定位，最近记录能返回该文献，对比页提供缺项与依据', async ({ page }) => {
  await page.goto('/')
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(resolve('docs/vell-research-plan.pdf'))
  await expect(tabs(page)).toHaveText(['Vell', '摘录', '标注'])
  const reader = page.getByLabel('PDF 阅读器')
  const number = reader.getByLabel('页码', { exact: true })
  await expect(number).toHaveValue('1')
  await number.fill('7')
  await number.press('Enter')
  const quote = '按需询问时间范围或筛选标准，'
  await reader.locator('.rd-text span').filter({ hasText: quote }).selectText()
  await page.locator('.rd-selection').getByText('高亮', { exact: true }).click()
  await expect(reader.locator('.rd-annotation span').first()).toBeVisible()
  await number.fill('1')
  await number.press('Enter')
  await expect(number).toHaveValue('1')
  await panel(page, '标注').click()
  const list = page.locator('#right .context-list')
  await expect(list.getByRole('heading')).toHaveText('第 7 页')
  await list.getByRole('button').filter({ hasText: quote }).press('Enter')
  await expect(number).toHaveValue('7')
  await go(page, '项目概览')
  await panel(page, '最近').click()
  await list.locator('button.list-row').first().click()
  await expect(number).toHaveValue('7')
  await openComparison(page)
  await expect(tabs(page)).toHaveText(['Vell', '缺项', '依据'])
  await panel(page, '缺项').click()
  await expect(list.locator('button.list-row').first()).toBeVisible()
})

test('暗色窄窗的右栏可通过键盘切换、收起并恢复输入', async ({ page }) => {
  await page.goto('/')
  await button(page, '暗色').click()
  await go(page, '实验')
  await page.setViewportSize({ width: 420, height: 650 })
  await button(page, '打开 Vell').click()
  await question(page).fill('核对结果')
  await expect(tabs(page)).toHaveText(['Vell', '计划', '结果'])
  await expect(panel(page, '收起右栏')).toBeInViewport({ ratio: 1 })
  await panel(page, '计划').press('Space')
  await expect(page.locator('#right .context-list')).toContainText('暂无计划中的实验')
  await panel(page, '结果').click()
  await expect(page.locator('#right .context-list')).toContainText('暂无实验结果')
  await panel(page, '收起右栏').press('Enter')
  await button(page, '打开 Vell').click()
  await expect(question(page)).toHaveValue('核对结果')
})

test('证据关系右栏与主筛选同步，从引用打开摘录笔记，再从关联回到原文', async ({ page }) => {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.getByLabel('页码', { exact: true })
  await number.fill('7')
  await number.press('Enter')
  const quote = '按需询问时间范围或筛选标准，'
  await page.locator('.rd-text span').filter({ hasText: quote }).first().selectText()
  await page.locator('.rd-selection').getByText('摘录', { exact: true }).click()
  await expect(page.locator('#right .side-note')).toContainText(quote)
  await go(page, '证据关系')
  await panel(page, '原文').click()
  const list = page.locator('#right .context-list')
  await expect(list).toContainText('第 7 页')
  const filter = page.getByLabel('筛选证据')
  await filter.fill('不存在的原句')
  await expect(list.locator('button.list-row')).toHaveCount(0)
  await filter.fill('筛选标准')
  await panel(page, '引用').click()
  await list.locator('button.list-row').filter({ hasText: '笔记' }).click()
  await expectNote(page, /筛选标准/)
  await panel(page, '关联').click()
  await list.locator('button.list-row').filter({ hasText: '第 7 页' }).press('Enter')
  await expect(number).toHaveValue('7')
})

test('右栏分支定位展开折叠的导图节点', async ({ page }) => {
  await page.goto('/')
  await go(page, '思维导图')
  await page.getByLabel('导图名称').fill('研究综述')
  await button(page, '新建导图').click()
  const active = page.locator('.me-tpc.selected .text')
  await expect(active).toHaveText('研究综述')
  for (const name of ['方法', '采样策略']) {
    await button(page, '添加子节点').click()
    const editor = page.getByRole('textbox', { name: '节点文字' })
    await editor.fill(name)
    await editor.press('Enter')
    await expect(active).toHaveText(name)
  }
  await page.locator('.me-tpc').filter({ hasText: '方法' }).click()
  await button(page, '折叠分支').click()
  await expect(page.locator('.me-tpc').filter({ hasText: '采样策略' })).toHaveCount(0)
  await panel(page, '分支').click()
  await page.locator('#right .context-list button.list-row').filter({ hasText: '采样策略' }).click()
  await expect(active).toHaveText('采样策略')
})
