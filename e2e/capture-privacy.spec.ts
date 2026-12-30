import { openModelSettings } from './openModelSettings'
import { expect, test, type Page } from '@playwright/test'
import { setupShortcut, fire } from './shortcutHost'
import { button, calls, completedMaterials, question, send, setup } from './assistantFixture'

const secret = '未存入项目的外部文字'
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const grant = async (page: Page) => {
  await setupShortcut(page)
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('test-local')
  await button(page, '保存设置').click()
  await page.evaluate(() => {
    const host = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> }
      }
    ).__TAURI_INTERNALS__
    const invoke = host.invoke
    let cancel: () => void
    host.invoke = async (command, args) => {
      if (command === 'start_assistant') {
        sessionStorage.setItem('model', JSON.stringify(args))
        return new Promise<void>((resolve) => {
          cancel = resolve
        })
      }
      if (command === 'stop_assistant') {
        sessionStorage.setItem('stopped', 'true')
        cancel()
        return
      }
      return invoke(command, args)
    }
  })
  await page.getByText('开始写作').click()
  await fire(page, 'vell-quick-capture')
  const capture = dialog(page, '快速摘录')
  await capture.getByLabel('系统快捷键').check()
  await capture.getByLabel(/带入其他应用/).check()
  await page.keyboard.press('Escape')
  await expect(capture).toHaveCount(0)
}
async function external(page: Page) {
  await fire(page, 'vell-quick-capture', secret)
  await expect(dialog(page, '快速摘录').getByLabel('摘录内容')).toHaveValue(secret)
}
async function revoke(page: Page, event = 'vell-cover') {
  await page.evaluate((event) => window.dispatchEvent(new Event(event)), event)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.getByText(secret, { exact: true })).toHaveCount(0)
  await expect(page.locator('[title="' + secret + '"]')).toHaveCount(0)
}

test('外部选区在执行中和预览插入时锁定，保留原问题和文稿，关闭所有临时副本', async ({ page }) => {
  await grant(page)
  await page.getByLabel('段落正文').fill('未改动的段落')
  await question(page).fill('保留我的问题')
  await external(page)
  await button(page, '解读摘录').click()
  await expect(button(page, '停止')).toBeVisible()
  await revoke(page)
  await expect(question(page)).toHaveValue('保留我的问题')
  await external(page)
  await button(page, '用于文稿').click()
  await expect(dialog(page, '用于文稿').getByLabel('段落预览')).toHaveValue(secret)
  await revoke(page)
  await expect(page.getByLabel('段落正文')).toHaveValue('未改动的段落')
  await expect(question(page)).toHaveValue('保留我的问题')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  expect(await page.evaluate(() => sessionStorage.getItem('saved'))).not.toContain(secret)
})

test('锁定或撤销外部选区时同时清除本次资料与附件，保留手动输入的问题', async ({ page }) => {
  await grant(page)
  await question(page).fill('将文本翻译成英文')
  for (const [command, event] of [
    ['翻译', 'vell-cover'],
    ['解读摘录', 'vell-revoke-selection'],
  ]) {
    await page.evaluate(() => sessionStorage.removeItem('stopped'))
    await external(page)
    await button(page, command).click()
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('model'))).toContain('read_material')
    await revoke(page, event)
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('stopped'))).toBe('true')
    await expect(button(page, '停止')).toHaveCount(0)
    await expect(question(page)).toHaveValue('将文本翻译成英文')
    await expect(button(page, '移除 外部选区')).toHaveCount(0)
  }
  await button(page, '本次资料').click()
  await button(page, '范围预览 · 0').click()
  await expect(dialog(page, '本次资料')).not.toContainText(secret)
  await dialog(page, '本次资料').getByRole('button', { name: '取消', exact: true }).click()
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  expect(await page.evaluate(() => sessionStorage.getItem('saved'))).not.toContain(secret)
  expect(await page.evaluate(() => sessionStorage.getItem('model'))).not.toContain(secret)
})

test('快速摘录只向工具授权本次文字，后续提问不会带入这轮回答', async ({ page }) => {
  await setup(page, true)
  await send(page, '此前的工作内容')
  await expect(page.getByText('合成回复 1', { exact: true }).first()).toBeVisible()
  await page.keyboard.press('Alt+Shift+v')
  const capture = dialog(page, '快速摘录')
  await capture.getByLabel('摘录内容').fill('三组样本的测量值')
  await button(page, '解读摘录').click()
  expect(await completedMaterials(page, 2)).toBe('三组样本的测量值')
  const request = (await calls(page))[1]
  expect(request.history).toEqual([])
  expect(request.prompt).not.toContain('三组样本的测量值')
  expect(request.prompt).not.toContain('captureOrigin')
  expect(request.prompt).not.toContain('此前的工作内容')
  await send(page, '继续上一个问题')
  await expect.poll(async () => (await calls(page)).length).toBe(3)
  expect((await calls(page))[2].history.map((m) => m.content)).toEqual(['此前的工作内容', '合成回复 1'])
})
