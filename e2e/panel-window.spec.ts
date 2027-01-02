import { expect, test, type Page } from '@playwright/test'
import { button, calls, question, send, setup } from './assistantFixture'
import { openModelSettings } from './openModelSettings'

const right = (page: Page) => page.locator('#right')
const tabs = (page: Page) => right(page).locator('.panel-tabs > button[aria-pressed]')
const exchanges = (page: Page) => right(page).locator('.exchange')

async function dropAttachment(popup: Page) {
  await question(popup).evaluate((input) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['样例数据'], '对照.md'))
    input.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  })
  await expect(button(popup, '移除 对照.md')).toBeVisible()
}

async function detach(page: Page) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), button(page, '独立窗口').click()])
  await expect(button(popup, '收回右栏')).toBeVisible()
  await expect(right(page)).toHaveCount(0)
  await expect(right(popup)).toHaveCount(1)
  return popup
}

test('独立窗口延续同一会话，随主窗口切换研究页面，收回时保留未发出的追问', async ({ page }) => {
  await setup(page)
  await send(page, '梳理研究目标')
  await expect(exchanges(page)).toContainText('合成回复 1')
  await question(page).fill('补充方法说明')
  const popup = await detach(page)
  await expect(tabs(popup)).toHaveText(['Vell', '最近', '摘录'])
  await expect(question(popup)).toHaveValue('补充方法说明')
  await expect(exchanges(popup)).toContainText('合成回复 1')
  await question(popup).press('Enter')
  await expect(exchanges(popup)).toHaveCount(2)
  await expect(exchanges(popup).last()).toContainText('合成回复 2')
  const requests = await calls(page)
  expect(requests).toHaveLength(2)
  expect(requests[1].sessionId).toBe(requests[0].sessionId)
  expect(requests[1].history.map((item) => item.content)).toEqual(['梳理研究目标', '合成回复 1'])
  const draft = '接下来核对复验数据'
  await question(popup).fill(draft)
  for (const [name, first, second] of [
    ['写作', '章节', '来源'],
    ['实验', '计划', '结果'],
  ]) {
    await page.locator('#left').getByRole('button', { name, exact: true }).click()
    await expect(tabs(popup)).toHaveText(['Vell', first, second])
    await expect(question(popup)).toHaveValue(draft)
    await expect(right(page)).toHaveCount(0)
  }
  // Space activates on keyup, so both keyboard events reach the button before the window closes.
  await Promise.all([popup.waitForEvent('close'), button(popup, '收回右栏').press('Space')])
  await expect(tabs(page)).toHaveText(['Vell', '计划', '结果'])
  await expect(question(page)).toHaveValue(draft)
  await expect(exchanges(page)).toHaveCount(2)
  await expect(exchanges(page).last()).toContainText('合成回复 2')
  expect(await calls(page)).toHaveLength(2)
})

test('暗色窄窗直接关闭后右栏回到主窗口，重新分离时沿用最新草稿', async ({ page }) => {
  await page.goto('/')
  await button(page, '暗色').click()
  const popup = await detach(page)
  await popup.setViewportSize({ width: 380, height: 610 })
  await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(button(popup, '收回右栏')).toBeInViewport({ ratio: 1 })
  await expect(question(popup)).toBeInViewport()
  await question(popup).fill('核对样本量')
  await popup.close()
  await expect(question(page)).toHaveValue('核对样本量')
  await question(page).fill('重新计算样本量')
  await expect(question(page)).toHaveValue('重新计算样本量')
  const reopened = await detach(page)
  await expect(question(reopened)).toHaveValue('重新计算样本量')
  await button(reopened, '收回右栏').click()
  await expect(right(page)).toHaveCount(1)
  await expect(question(page)).toHaveValue('重新计算样本量')
})

test('浏览器阻止独立窗口时仍能继续编辑原右栏', async ({ page }) => {
  await page.goto('/')
  await question(page).fill('保留研究问题')
  await page.evaluate(() => {
    window.open = () => null
  })
  await button(page, '独立窗口').click()
  await expect(question(page)).toHaveValue('保留研究问题')
  await question(page).fill('补充研究问题')
  await expect(question(page)).toHaveValue('补充研究问题')
  await expect(button(page, '独立窗口')).toBeEnabled()
  expect(page.context().pages()).toHaveLength(1)
})

test('两种窗口均无设置按钮，统一设置生效，主窗口可直接收回当前工具', async ({ page }) => {
  await page.goto('/')
  await expect(button(page, '独立窗口')).toBeVisible()
  await expect(right(page).getByRole('button', { name: /模型设置|连接模型|选择模型/ })).toHaveCount(0)
  const popup = await detach(page)
  await expect(right(popup).getByRole('button', { name: /模型设置|连接模型|选择模型/ })).toHaveCount(0)
  const picker = right(popup).getByRole('combobox', { name: '切换模型' })
  await expect(picker.locator('option:checked')).toHaveText('未连接模型')
  await picker.click()
  await popup.getByRole('listbox').getByRole('option', { name: '管理模型…' }).click()
  await expect(page.getByLabel('服务地址')).toBeVisible()
  await expect(popup.locator('.panel-host')).not.toHaveAttribute('inert', '')
  await expect(question(popup)).toBeEditable()
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('test-connection')
  await button(page, '保存设置').click()
  await expect(picker.locator('option:checked')).toHaveText('本地 · test-connection')
  await button(page, '暗色').click()
  await expect(popup.locator('html')).toHaveAttribute('data-theme', 'dark')
  await openModelSettings(page)
  await page.getByLabel('模型', { exact: true }).fill('second')
  await button(page, '保存设置').click()
  await question(popup).fill('继续核对附件')
  await dropAttachment(popup)
  await picker.click()
  await popup.getByRole('listbox').getByRole('option', { name: '本地 · test-connection' }).click()
  await expect(picker.locator('option:checked')).toHaveText('本地 · test-connection')
  await expect(question(popup)).toHaveValue('继续核对附件')
  await expect(button(popup, '移除 对照.md')).toBeVisible()
  await button(popup, '最近').click()
  await expect(button(popup, '最近')).toHaveAttribute('aria-pressed', 'true')
  await button(page, '收回右栏').click()
  await expect(button(page, '最近')).toHaveAttribute('aria-pressed', 'true')
})

test('独立窗口保留对话拖放与提示，锁定时同步关闭', async ({ page }) => {
  await page.goto('/')
  const popup = await detach(page)
  // After detaching, the main window's own return button sits under the old pointer.
  await page.mouse.move(220, 300)
  await button(popup, '新会话').hover()
  await expect(popup.getByRole('tooltip')).toHaveText('新会话')
  await button(popup, '上下文用量').click()
  await expect(popup.getByRole('tooltip')).toHaveText('连接模型后显示上下文用量')
  await expect(popup.getByRole('tooltip')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('tooltip')).toHaveCount(0)
  await dropAttachment(popup)
  await question(popup).press('/')
  await expect(popup.getByRole('searchbox', { name: '搜索技能' })).toBeFocused()
  await expect(page.getByRole('dialog', { name: '选择技能' })).toHaveCount(0)
  await popup.keyboard.press('Escape')
  await expect(question(popup)).toBeFocused()
  await expect(button(popup, '移除 对照.md')).toBeVisible()
  await Promise.all([
    popup.waitForEvent('close'),
    page.evaluate(() => window.dispatchEvent(new Event('vell-cover'))),
  ])
  await expect(button(page, '独立窗口')).toBeVisible()
})
