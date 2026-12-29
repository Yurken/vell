import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const panel = (page: Page, name: string) => button(page.locator('#right'), name)
const rows = (page: Page) => page.locator('#right .context-list button.list-row')

test('右栏章节随标题编辑更新，键盘和鼠标均能定位到对应标题', async ({ page }) => {
  await page.goto('/')
  await button(page.locator('#left'), '写作').click()
  await button(page, '写作工具').click()
  await button(page, '模板').click()
  await button(page, '新建研究论文').click()
  const headings = page.getByLabel('章节标题', { exact: true })
  await expect(headings).toHaveCount(6)
  await panel(page, '章节').click()
  await expect(rows(page)).toHaveCount(6)
  await rows(page).filter({ hasText: '讨论' }).press('Enter')
  await expect(headings.nth(4)).toBeFocused()
  await headings.nth(4).fill('误差分析与讨论')
  await expect(rows(page).nth(4)).toContainText('误差分析与讨论')
  await rows(page).first().click()
  await expect(headings.first()).toBeFocused()
  await expect(headings.nth(4)).toHaveValue('误差分析与讨论')
})

async function submission(page: Page) {
  await page.goto('/')
  await button(page.locator('#left'), '投稿').click()
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('研究季刊')
  await button(page, '保存投稿').click()
}

test('右栏清单定位展开对应事项，按空格核对后同步显示完成状态', async ({ page }) => {
  await submission(page)
  const checks = page.locator('.submission-checks')
  await expect(checks).toHaveJSProperty('open', false)
  await panel(page, '清单').click()
  const row = rows(page).filter({ hasText: '引文与书目' })
  await expect(row).toContainText('待核对')
  await row.click()
  await expect(checks).toHaveJSProperty('open', true)
  const item = checks.getByRole('checkbox', { name: '引文与书目', exact: true })
  await expect(item).toBeFocused()
  await expect(item).not.toBeChecked()
  await page.keyboard.press('Space')
  await expect(item).toBeChecked()
  await expect(row).toContainText('已完成')
})

test('从右栏切换审稿意见时保留每条意见各自的回复草稿', async ({ page }) => {
  await submission(page)
  const comments = ['请说明样本构成。', '请补充对照组结果。']
  const reply = page.getByLabel('回复草稿')
  for (const text of comments) {
    await button(page, '添加意见').click()
    await page.getByLabel('审稿意见原文').fill(text)
    await button(page, '保存意见').click()
    await reply.fill('答复草稿 · ' + text)
  }
  await panel(page, '意见').click()
  await expect(rows(page)).toHaveCount(2)
  for (const text of comments) {
    await rows(page).filter({ hasText: text }).click()
    await expect(page.locator('.sub-reviews .sub-text')).toHaveText(text)
    await expect(reply).toHaveValue('答复草稿 · ' + text)
  }
})

test('右栏分别列出实验计划与观测结果，点击后打开各自的运行记录', async ({ page }) => {
  await page.goto('/')
  await button(page.locator('#left'), '实验').click()
  const cases = [
    ['计划', '计划中', '跨域复测', '预期结果', '目标值 90%'],
    ['结果', '已记录', '基线测量', '结果', '准确率 = 83%'],
  ] as const
  for (const [, status, name, field, value] of cases) {
    await button(page, '记录实验').click()
    const form = page.getByRole('dialog', { name: '记录实验', exact: true })
    await form.getByLabel('实验名称').fill(name)
    await form.getByLabel('实验状态').selectOption(status)
    await form.getByLabel(field, { exact: true }).fill(value)
    await button(form, '保存记录').click()
  }
  for (const [tab, , name, , value] of cases) {
    await panel(page, tab).click()
    await expect(rows(page)).toHaveCount(1)
    await rows(page).filter({ hasText: name }).click()
    const details = page.getByRole('dialog', { name: '运行记录', exact: true })
    await expect(details).toContainText(name)
    await expect(details).toContainText(value)
    await button(details, '关闭').click()
  }
})
