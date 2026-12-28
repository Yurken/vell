import { test, expect, type Page } from '@playwright/test'

type Shortcut = { event: string; payload?: string }
const fire = (page: Page, event: string, payload?: string) =>
  page.evaluate((detail) => window.dispatchEvent(new CustomEvent('test-desktop', { detail })), {
    event,
    payload,
  })
test('桌面外部选区须单独启用，不持久化，锁定清空并拒收；再次关闭后只接收 Vell 内选区', async ({ page }) => {
  await page.addInitScript(() => {
    let counter = 0
    const handlers = new Map<number, (e: Shortcut) => void>()
    const events = new Map<number, string>()
    window.addEventListener('test-desktop', (e) => {
      const item = (e as CustomEvent<Shortcut>).detail
      for (const [id, event] of events) if (event === item.event) handlers.get(id)?.(item)
    })
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback(cb: (e: Shortcut) => void) {
          handlers.set(++counter, cb)
          return counter
        },
        unregisterCallback(id: number) {
          handlers.delete(id)
        },
        async invoke(
          cmd: string,
          args: { event: string; handler: number; eventId: number; data: string; revision: number },
        ) {
          if (cmd === 'plugin:event|listen') {
            events.set(args.handler, args.event)
            return args.handler
          }
          if (cmd === 'plugin:event|unlisten') {
            events.delete(args.eventId)
            return
          }
          if (cmd === 'load_workspace') return { revision: 0, data: null }
          if (cmd === 'save_workspace') {
            sessionStorage.setItem('saved', args.data)
            return args.revision + 1
          }
          if (cmd === 'set_capture_shortcut') {
            sessionStorage.setItem('registered', JSON.stringify(args))
            return
          }
          if (cmd === 'start_assistant') sessionStorage.setItem('model', 'called')
        },
      },
    })
  })
  await page.goto('/')
  await page.getByText('开始写作').click()
  const form = page.getByRole('dialog', { name: '快速摘录' })
  const area = form.getByLabel('摘录内容')
  const option = form.getByLabel(/带入其他应用/)
  const registered = async () =>
    page.evaluate(() => JSON.parse(sessionStorage.getItem('registered') ?? 'null'))
  await expect.poll(registered).toEqual({ enabled: false, selection: false })
  await fire(page, 'vell-quick-capture', '未授权的选区')
  await expect(area).toHaveValue('')
  await form.getByLabel('系统快捷键').check()
  await expect.poll(registered).toEqual({ enabled: true, selection: false })
  await expect(option).not.toBeChecked()
  await option.check()
  await expect.poll(registered).toEqual({ enabled: true, selection: true })
  await page.keyboard.press('Escape')
  await fire(page, 'vell-quick-capture', '外部未保存内容')
  await expect(area).toHaveValue('外部未保存内容')
  await fire(page, 'vell-quick-capture', '覆盖')
  await expect(area).toHaveValue('外部未保存内容')
  await page.evaluate(() => {
    document.documentElement.dataset.vellLocked = 'true'
    window.dispatchEvent(new Event('vell-cover'))
  })
  await expect(form).toHaveCount(0)
  await fire(page, 'vell-quick-capture', '锁定中的内容')
  await page.evaluate(() => {
    delete document.documentElement.dataset.vellLocked
  })
  await expect(form).toHaveCount(0)
  await fire(page, 'vell-quick-capture', '')
  await expect(area).toHaveValue('')
  await option.uncheck()
  await expect.poll(registered).toEqual({ enabled: true, selection: false })
  await page.keyboard.press('Escape')
  await fire(page, 'vell-quick-capture', '再次拒绝')
  await expect(area).toHaveValue('')
  await page.keyboard.press('Escape')
  const body = page.getByLabel('段落正文')
  await body.fill('正文选区')
  await body.selectText()
  await fire(page, 'vell-reader-capture')
  await expect(area).toHaveValue('正文选区')
  await page.keyboard.press('Escape')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  const saved = await page.evaluate(() => [sessionStorage.getItem('saved'), sessionStorage.getItem('model')])
  expect(saved[0]).toContain('正文选区')
  expect(saved[0]).not.toMatch(/外部未保存内容|未授权的选区|锁定中的内容|再次拒绝/)
  expect(saved[1]).toBeNull()
})
