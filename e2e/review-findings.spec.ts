import { expect, test, type Locator, type Page } from '@playwright/test'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const go = (p: Page, label: string) => p.locator('#left .nav').filter({ hasText: label }).first().click()
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const body = (p: Page) => p.getByLabel('段落正文').first()

async function selected(p: Page, expected: string) {
  await expect(body(p)).toBeFocused()
  await expect
    .poll(() =>
      body(p).evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd)),
    )
    .toBe(expected)
}
async function submission(page: Page) {
  await go(page, '投稿')
  await button(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('评测方法学刊')
  await button(page, '保存投稿').click()
}
async function checks(page: Page) {
  await button(page, '投稿材料').click()
  const box = dialog(page, '投稿材料')
  await button(box, '预审意见').click()
  return box
}

test('正文与实验的差异在写作、工具、投稿三处一致，均选中原始全角百分数', async ({ page }) => {
  await page.goto('/')
  await go(page, '实验')
  await button(page, '记录实验').click()
  const form = dialog(page, '记录实验')
  await form.getByLabel('实验名称').fill('基准评测')
  await form.getByLabel('参数').fill('private-config')
  await form.getByLabel('结果', { exact: true }).fill('准确率 = 79%')
  await button(form, '保存记录').click()
  await button(page, '基准评测 · 用于文稿').click()
  await button(page, '插入段落').click()
  const wrong = '８７．０％'
  await body(page).fill('按文献 [12, 15–18] 的 F1 口径，ﬁ 指标的准确率为 ' + wrong + '。')
  await button(page, '写作工具').click()
  const review = dialog(page, '写作工具')
  await button(review, '核对引用').click()
  await expect(review).toContainText('数值待核对')
  await expect(review).not.toContainText('private-config')
  await button(review, '定位段落').click()
  await selected(page, wrong)
  await go(page, '工具')
  await button(page, '文稿校验').click()
  const tool = dialog(page, '文稿校验')
  await expect(tool.getByRole('button', { name: /数值待核对/ })).toHaveCount(1)
  await tool.getByRole('button', { name: /数值待核对/ }).click()
  await selected(page, wrong)
  await submission(page)
  const panel = await checks(page)
  await expect(panel).toContainText('结果与证据 · 1 项待核对')
  await expect(panel).not.toContainText('private-config')
  await panel.getByRole('button', { name: /数值待核对/ }).click()
  await selected(page, wrong)
  await page.keyboard.insertText('79%')
  await expect(body(page)).toHaveValue(/准确率为 79%。/)
  await button(page, '写作工具').click()
  await button(review, '核对引用').click()
  await expect(review).toContainText('待核对 · 0')
  await expect(page.locator('.exchange')).toHaveCount(0)
})

test('文稿校验不把 F1 和参考编号算作观测数值，定位到真正的占位标记', async ({ page }) => {
  await page.goto('/')
  await go(page, '写作')
  await body(page).fill('F1 见文献 [1, 4-6]，方法见下文。'.repeat(5) + '这里需要 FIXME。')
  await go(page, '工具')
  await button(page, '文稿校验').click()
  const box = dialog(page, '文稿校验')
  await expect(box).not.toContainText('数字未关联来源')
  await box.getByRole('button', { name: /待补内容/ }).click()
  await selected(page, 'FIXME')
})

test('已归档预审只列冻结稿的问题，不能跳到后续轮次修改', async ({ page }) => {
  await page.goto('/')
  await go(page, '写作')
  await body(page).fill('原轮次测量值为 87%。')
  await submission(page)
  await button(page, '保存送审稿').click()
  await button(dialog(page, '送审稿'), '关闭').click()
  await button(page, '新建返修轮次').click()
  await button(page, '开始下一轮').click()
  await button(page, '打开文稿').click()
  await body(page).fill('后续稿件 TODO。')
  await go(page, '投稿')
  await button(page, '上一轮').click()
  const preview = await checks(page)
  await expect(preview).toContainText('按本轮送审稿核对')
  await expect(preview).toContainText('原轮次测量值为 87%')
  await expect(preview).not.toContainText('后续稿件')
  await expect(preview.getByRole('button', { name: /数字未关联来源/ })).toHaveCount(0)
  await expect(preview.getByLabel('预审意见内容')).not.toBeEditable()
  await expect(button(preview, '请 Vell 预审')).toHaveCount(0)
})
