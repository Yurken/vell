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

test('从预审精确选中占位标记，修订后回到同一轮，下一项自动聚焦，全部处理后清空', async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await body(p).fill('对照组的统计过程 TODO　样本量为 ４２。')
  await submission(p)
  const box = await checks(p)
  await box.getByLabel('预审意见内容').fill('本轮补核对照组')
  await box.getByRole('button', { name: /待补内容/ }).click()
  await selected(p, 'TODO')
  await p.keyboard.insertText('已核对')
  await button(p, '返回预审').click()
  await expect(box).toContainText('评测方法学刊 · 第 1 轮')
  await expect(box.getByLabel('预审意见内容')).toHaveValue('本轮补核对照组')
  await expect(box.getByRole('button', { name: /待补内容/ })).toHaveCount(0)
  const second = box.getByRole('button', { name: /数字未关联来源/ })
  await expect(second).toBeFocused()
  await p.keyboard.press('Enter')
  await selected(p, '４２')
  await p.keyboard.insertText('四十二')
  await button(p, '返回预审').click()
  await expect(box).toContainText('结果与证据 · 0 项待核对')
  await expect(box.getByLabel('预审意见内容')).toHaveValue('本轮补核对照组')
  await button(box, '关闭').click()
  await go(p, '写作')
  await expect(button(p, '返回预审')).toHaveCount(0)
  await expect(body(p)).toHaveValue('对照组的统计过程 已核对　样本量为 四十二。')
})
test('文稿校验按同一段中的不同数字跳转，返回后根据最新正文选中下一处，关闭不重开', async ({ page: p }) => {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await body(p).fill('观察到 13% 和 18% 的差异，随访 25 天。')
  await go(p, '工具')
  await button(p, '文稿校验').click()
  const list = dialog(p, '文稿校验')
  const items = list.getByRole('button', { name: /数字未关联来源/ })
  await expect(items).toHaveCount(3)
  await items.nth(1).click()
  await selected(p, '18%')
  await button(p, '返回校验').click()
  await expect(items.nth(1)).toBeFocused()
  await p.keyboard.press('Enter')
  await selected(p, '18%')
  await p.keyboard.insertText('部分')
  await button(p, '返回校验').click()
  await expect(items).toHaveCount(2)
  await expect(items.last()).toBeFocused()
  await p.keyboard.press('Enter')
  await selected(p, '25')
  await button(p, '返回校验').click()
  await p.keyboard.press('Escape')
  await go(p, '写作')
  await go(p, '工具')
  await expect(list).toHaveCount(0)
})

test('超过一屏的段落核对时，滚动窗口露出命中的那一行', async ({ page: p }) => {
  await p.setViewportSize({ width: 1050, height: 650 })
  await p.goto('/')
  await p.getByText('开始写作').click()
  const series = Array.from({ length: 80 }, () => '样本描述。')
  series[5] = '待补'
  series[73] = '校验值 72%'
  const text = series.join('\n')
  await body(p).fill(text)
  await go(p, '工具')
  await button(p, '文稿校验').click()
  const list = dialog(p, '文稿校验')
  for (const [category, term, line] of [
    ['数字未关联来源', '72%', 73],
    ['待补内容', '待补', 5],
  ] as const) {
    await list.getByRole('button', { name: new RegExp(category) }).click()
    await selected(p, term)
    await expect
      .poll(() =>
        body(p).evaluate((field, n) => {
          const y =
            field.getBoundingClientRect().top + parseFloat(getComputedStyle(field).lineHeight) * (n + 0.5)
          const pane = field.closest('.scroller')!
          return (
            y > pane.querySelector('.writebar')!.getBoundingClientRect().bottom &&
            y < pane.getBoundingClientRect().bottom
          )
        }, line),
      )
      .toBe(true)
    if (line === 73) {
      await p.keyboard.insertText('已核验')
      await expect(body(p)).toHaveValue(text.replace('72%', '已核验'))
      await expect
        .poll(() => body(p).evaluate((el) => el.closest('.scroller')!.scrollTop))
        .toBeGreaterThan(1600)
    }
    await button(p, '返回校验').click()
  }
})
