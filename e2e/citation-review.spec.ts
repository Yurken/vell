import { test, expect, type Page, type Locator } from '@playwright/test'
import { fillNote } from './noteEditor'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const phrase = '按需询问时间范围或筛选标准，'
async function open(page: Page) {
  await button(page, '写作工具').click()
  await button(page, '核对引用').click()
  return page.getByRole('dialog', { name: '写作工具' })
}

async function write(page: Page, excerpt = false) {
  await page.goto('/')
  await page.getByText(/打开示例文献/).click()
  const number = page.locator('.rd-pagenum')
  await number.fill('7')
  await number.press('Enter')
  const text = page.locator('.rd-text span').filter({ hasText: phrase }).first()
  await expect(text).toBeVisible()
  if (excerpt) {
    await text.selectText()
    await page.locator('.rd-popup').getByText('摘录', { exact: true }).click()
    await button(page, '打开笔记').click()
    await fillNote(page, '私有笔记，不属于原句')
  }
  await page.locator('#left').getByText('写作', { exact: true }).click()
  const body = page.getByLabel('段落正文')
  await body.fill('按需询问时间范围，筛选后获得 83 条。')
  return body
}

test('从线索选原文补引可撤销，逐条选择后只准备正文和摘录', async ({ page }) => {
  const body = await write(page, true)
  const review = await open(page)
  await expect(review).toContainText('数字未关联来源')
  const citation = page.locator('.paragraph .cite')
  for (let i = 0; i < 2; i++) {
    if (i) await open(page)
    await button(review, '补充引用').click()
    const picker = page.getByRole('dialog', { name: '补充引用' })
    await expect(button(picker, '确认添加')).toBeDisabled()
    await expect(picker).toContainText('同含')
    await expect(picker).toContainText(phrase)
    await expect(picker).not.toContainText('私有笔记')
    await picker.getByRole('radio', { name: /第 7 页/ }).check()
    await button(picker, '确认添加').click()
    await expect(body).toBeFocused()
    await expect(citation).toHaveAttribute('title', phrase)
    await expect(body).toHaveValue('按需询问时间范围，筛选后获得 83 条。')
    if (!i) {
      await button(page, '撤销修改').click()
      await expect(citation).toHaveCount(0)
    }
  }
  await open(page)
  await expect(review).toContainText('未在所附原句或结果中找到相同数值 · 83')
  const quote = review.getByRole('checkbox', { name: /第 7 页/ })
  await expect(quote).not.toBeChecked()
  await quote.check()
  await button(review, '交给 Vell').click()
  await expect(page.getByLabel('询问 Vell', { exact: true })).toHaveValue(/逐项对照正文/)
  await button(page, '本次资料').click()
  const materials = page.getByRole('dialog')
  await expect(materials).toContainText(phrase)
  await expect(materials).toContainText('83 条')
  await expect(materials).not.toContainText('私有笔记')
  await expect(page.locator('.exchange')).toHaveCount(0)
})

test('仅有页码时不构造原句，可从窄窗定位段落和原文', async ({ page }) => {
  const body = await write(page)
  await body.press('Control+Alt+c')
  await page.locator('.citation-results button').filter({ hasText: '阅读位置' }).first().click()
  await button(page, '保存引用').click()
  const review = await open(page)
  await expect(review).toContainText('仅有页码')
  await expect(review.getByRole('checkbox')).toHaveCount(0)
  await button(review, '定位段落').click()
  await expect(body).toBeFocused()
  await open(page)
  await page.setViewportSize({ width: 390, height: 740 })
  await expect(review).toBeVisible()
  expect(await review.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy()
  await button(review, '查看原文').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
})

test('实验只选入已记录结果，配置和日志不进入助手资料', async ({ page }) => {
  await page.goto('/')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  await button(page, '记录实验').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('实验名称').fill('基线')
  await dialog.getByLabel('参数').fill('private-config')
  await dialog.getByLabel('结果').fill('acc=79%')
  await dialog.getByText('复现条件与代码').click()
  await dialog.getByLabel('运行日志').fill('private-log')
  await button(page, '保存记录').click()
  await button(page, '基线 · 用于文稿').click()
  await button(page, '插入段落').click()
  await page.getByLabel('段落正文').fill('准确率 87%。')
  const review = await open(page)
  await expect(review).toContainText('数值待核对')
  await expect(review).not.toContainText('private-')
  await review.getByRole('checkbox', { name: '实验结果 · 基线' }).check()
  await button(review, '交给 Vell').click()
  await button(page, '本次资料').click()
  await expect(dialog).toContainText('准确率 87%')
  await expect(dialog).toContainText('acc=79%')
  await expect(dialog).not.toContainText('private-')
  await expect(page.locator('.exchange')).toHaveCount(0)
})
