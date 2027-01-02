import { test, expect, type Page } from '@playwright/test'
import { openModelSettings as open } from './openModelSettings'
import type { Workspace } from '../src/shared/model'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const save = (page: Page) => button(page, '保存设置').click()
const key = (page: Page) => page.getByLabel('API 密钥', { exact: true })
const address = (page: Page) => page.getByLabel('服务地址', { exact: true })
const model = (page: Page) => page.getByLabel('模型', { exact: true })
const provider = (page: Page) => page.getByLabel('接口', { exact: true })
const question = (page: Page) => page.getByLabel('Vell 任务说明', { exact: true })
const local = 'http://127.0.0.1:11434/v1'
const remote = 'https://mock.invalid/api'
const secret = 'synthetic-only-9f3'

async function persisted(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  return page.evaluate(
    () =>
      new Promise<Workspace>((resolve, reject) => {
        const request = indexedDB.open('vell-local')
        request.onsuccess = () => {
          const read = request.result.transaction('state').objectStore('state').get('workspace')
          read.onsuccess = () => {
            const data = JSON.parse(read.result.data) as Workspace
            request.result.close()
            resolve(data)
          }
          read.onerror = () => reject(read.error)
        }
      }),
  )
}

async function mock(page: Page) {
  await page.evaluate(() => {
    const hooks = new Map<number, (item: unknown) => void>()
    let id = 0
    const calls: object[] = []
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (raw: unknown) => void) {
          hooks.set(++id, fn)
          return id
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(
          name: string,
          args: {
            request: {
              taskId: string
              sessionId: string
              projectId: string
              history: unknown[]
              apiKey: string
              baseUrl: string
              prompt: string
              modelChanged?: boolean
            }
            onEvent: { id: number }
          },
        ) {
          if (name !== 'start_assistant') throw Error(name)
          const { taskId, sessionId, projectId, apiKey, history, prompt, baseUrl } = args.request
          calls.push({ baseUrl, hasCredential: !!apiKey, history: history.length })
          sessionStorage.setItem('safe-summary', JSON.stringify(calls))
          sessionStorage.setItem('handoff', String(args.request.modelChanged === true))
          const callback = hooks.get(args.onEvent.id)!
          let index = 0
          const emit = (event: object) =>
            callback({ index: index++, message: { taskId, sessionId, projectId, ...event } })
          emit({ type: 'started' })
          emit({ type: 'delta', text: '本机模拟' + calls.length })
          if (prompt === '慢速回复') {
            await new Promise<void>((resolve) =>
              window.addEventListener('finish-reply', () => resolve(), { once: true }),
            )
          }
          if (prompt !== '无数据')
            emit({
              type: 'usage',
              usage:
                prompt === '部分' ? { calls: 1, input: 2, partial: true } : { calls: 1, input: 5, output: 0 },
            })
          emit({ type: 'done' })
          callback({ index, end: true })
        },
      },
    })
  })
}

async function send(page: Page, text: string) {
  await question(page).fill(text)
  await question(page).press('Enter')
  await expect(question(page)).toHaveValue('')
}

async function firstModel(page: Page) {
  await page.goto('/')
  await open(page)
  await expect(page.getByLabel('仅连接本机模型')).toBeChecked()
  await address(page).fill(local)
  await model(page).fill('model-a')
  await key(page).fill(secret)
  await button(page, '设为常用模型').click()
  await save(page)
}

test('生成时可改选或撤销下轮模型，本轮保持原模型，交接只出现一次', async ({ page }) => {
  await firstModel(page)
  for (const name of ['model-b', 'model-c']) {
    await open(page)
    await model(page).fill(name)
    await save(page)
  }
  await mock(page)
  await send(page, '慢速回复')
  const picker = page.getByRole('combobox', { name: '切换模型' })
  const label = picker.locator('option:checked')
  const choose = async (name: string) => {
    await picker.click()
    await page.getByRole('listbox').getByRole('option', { name, exact: true }).click()
  }
  await expect(page.locator('.exchange')).toContainText('本机模拟1')
  await question(page).fill('接着分析')
  await choose('本地 · model-a')
  await expect(label).toHaveText('下轮 · 本地 · model-a')
  await expect(page.locator('.answer-model')).toHaveText('model-c')
  await choose('撤销切换')
  await expect(label).toHaveText('本地 · model-c')
  await choose('本地 · model-a')
  await choose('本地 · model-b')
  await expect(label).toHaveText('下轮 · 本地 · model-b')
  await expect(button(page, '停止')).toBeVisible()
  await expect(question(page)).toHaveValue('接着分析')
  expect((await persisted(page)).settings.model).toBe('model-c')
  await page.evaluate(() => window.dispatchEvent(new Event('finish-reply')))
  await expect(label).toHaveText('本地 · model-b')
  await expect(page.locator('.exchange')).toHaveCount(1)
  await question(page).press('Enter')
  await expect(page.locator('.exchange').last()).toContainText('本机模拟2')
  await expect(page.locator('.answer-model')).toHaveText(['model-c', 'model-b'])
  const handoff = () => page.evaluate(() => sessionStorage.getItem('handoff'))
  expect(await handoff()).toBe('true')
  await send(page, '继续')
  await expect(page.locator('.exchange').last()).toContainText('本机模拟3')
  expect(await handoff()).toBe('false')
  const saved = (await persisted(page)).projects[0]
  expect(saved.messages.map((m) => m.model)).toEqual(['model-c', 'model-b', 'model-b'])
  expect(saved.messages.every((m) => m.sessionId === saved.sessionId)).toBe(true)
})

test('直接切换常用和最近模型保留当前上下文和草稿，主动新建对话后清空上下文', async ({ page }) => {
  await firstModel(page)
  const picker = page.getByRole('combobox', { name: '切换模型' })
  const menu = page.getByRole('listbox', { name: '切换模型选项' })
  const label = picker.locator('option:checked')
  await picker.click()
  await menu.getByRole('option', { name: '管理模型…' }).click()
  await page.getByLabel('仅连接本机模型').uncheck()
  await address(page).fill(remote)
  await model(page).fill('model-b')
  await key(page).fill('only-for-b')
  await save(page)
  await mock(page)
  await send(page, '旧对话')
  await expect(page.locator('.exchange').last()).toContainText('本机模拟1')
  await question(page).fill('未发出的问题')
  await picker.click()
  await expect(menu.locator('.select-group')).toHaveText(['常用', '最近使用'])
  await menu.getByRole('option', { name: '本地 · model-a' }).click()
  await expect(label).toHaveText('本地 · model-a')
  await expect(page.locator('.exchange')).toContainText('本机模拟1')
  await expect(question(page)).toHaveValue('未发出的问题')
  await expect(question(page)).toBeFocused()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.setViewportSize({ width: 1050, height: 640 })
  await button(page, '暗色').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await picker.press('Enter')
  await expect(menu).toBeInViewport({ ratio: 1 })
  await picker.press('Escape')
  await expect(menu).toBeHidden()
  await picker.press('ArrowDown')
  await picker.press('Enter')
  const dialog = page.getByRole('dialog', { name: '切换模型' })
  await expect(dialog).toContainText(remote)
  await page.keyboard.press('Escape')
  await expect(label).toHaveText('本地 · model-a')
  await question(page).press('Enter')
  await expect(page.locator('.exchange').last()).toContainText('本机模拟2')
  await picker.click()
  await menu.getByRole('option', { name: 'model-b' }).click()
  await button(page, '允许并切换').click()
  await expect(label).toHaveText('model-b')
  await expect(question(page)).toBeFocused()
  await expect(page.locator('.exchange')).toHaveCount(2)
  await send(page, '接着上文回答')
  await expect(page.locator('.exchange').last()).toContainText('本机模拟3')
  const saved = await persisted(page)
  expect(saved.settings).toMatchObject({ model: 'model-b', offline: false, baseUrl: remote })
  const current = saved.projects[0]
  expect(current.messages.map((m) => m.model)).toEqual(['model-b', 'model-a', 'model-b'])
  expect(current.messages.every((m) => m.sessionId === current.sessionId)).toBe(true)
  await button(page, '新会话').click()
  await expect(page.locator('.exchange')).toHaveCount(0)
  await send(page, '从头开始')
  await expect(page.locator('.exchange')).toContainText('本机模拟4')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('safe-summary')!))
  expect(calls).toEqual([
    { baseUrl: remote, hasCredential: true, history: 0 },
    { baseUrl: local, hasCredential: false, history: 2 },
    { baseUrl: remote, hasCredential: false, history: 4 },
    { baseUrl: remote, hasCredential: false, history: 0 },
  ])
})

test('切换地址和接口清空密钥，切回不复用，常用历史与检索权限相互独立', async ({ page }) => {
  await firstModel(page)
  const label = page.locator('.composer .model option:checked')
  await expect(label).toHaveText('本地 · model-a')
  const first = await persisted(page)
  expect(first.modelProfiles).toHaveLength(1)
  expect(JSON.stringify(first)).not.toContain(secret)
  expect(first.modelProfiles?.[0].favorite).toBe(true)
  await mock(page)
  await send(page, '本机')
  await open(page)
  await expect(key(page)).toHaveValue(secret)
  await provider(page).selectOption('responses')
  await expect(key(page)).toHaveValue('')
  await key(page).fill('temporary-only')
  await address(page).fill(remote)
  await expect(key(page)).toHaveValue('')
  await model(page).fill('model-b')
  await save(page)
  await expect(page.getByRole('alert')).toContainText('仅本机')
  await page.getByLabel('仅连接本机模型').uncheck()
  await page.getByLabel('允许手动联网检索文献').check()
  await save(page)
  await expect(label).toHaveText('model-b')
  await expect(page.locator('.composer .model')).toHaveAttribute('title', 'model-b · ' + remote)
  await send(page, '无数据')
  await open(page)
  await key(page).fill('temporary-only')
  await page.getByLabel('切换配置').selectOption(first.modelProfiles![0].id)
  await expect(address(page)).toHaveValue(local)
  await expect(key(page)).toHaveValue('')
  await expect(page.getByLabel('仅连接本机模型')).toBeChecked()
  await expect(page.getByLabel('允许手动联网检索文献')).toBeChecked()
  await save(page)
  await expect(label).toHaveText('本地 · model-a')
  await send(page, '部分')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('safe-summary')!))
  expect(calls).toEqual([
    { baseUrl: local, hasCredential: true, history: 0 },
    { baseUrl: remote, hasCredential: false, history: 2 },
    { baseUrl: local, hasCredential: false, history: 4 },
  ])
  const data = await persisted(page)
  expect(JSON.stringify(data)).not.toMatch(/temporary-only|synthetic-only|apiKey/)
  expect(data.modelProfiles).toHaveLength(2)
  await page.reload()
  await open(page)
  await expect(key(page)).toHaveValue('')
  await button(page, '模型用量').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('输入 7 · 输出 0 · 部分')
  await expect(dialog).toContainText('部分报告 1 轮')
  await expect(dialog).toContainText('未报告 1 轮')
  await expect(dialog.locator('.list-row').filter({ hasText: 'model-b' })).toContainText('用量未报告')
  await page.getByLabel('用量时间范围').selectOption('7')
  await expect(dialog.locator('.list-row')).toHaveCount(2)
  await button(page, '配置历史').click()
  await button(page, '载入配置 model-b').click()
  await expect(page.getByLabel('仅连接本机模型')).toBeChecked()
  await expect(address(page)).toHaveValue(remote)
  await button(page, '取消').click()
  await open(page)
  await expect(address(page)).toHaveValue(local)
})

test('配置收藏、清理和取消不更改模型会话，凭据或查询参数不得写入历史', async ({ page }) => {
  await firstModel(page)
  await mock(page)
  await send(page, '已保留')
  await open(page)
  await address(page).fill('https://mock.invalid/v1?secret=placeholder')
  await page.getByLabel('仅连接本机模型').uncheck()
  await save(page)
  await expect(page.getByRole('alert')).toContainText('凭据')
  await button(page, '取消').click()
  await open(page)
  await expect(key(page)).toHaveValue(secret)
  await button(page, '配置历史').click()
  await button(page, '取消常用 model-a').click()
  await button(page, '移除配置 model-a').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await button(page, '撤销移除').click()
  await expect(button(page, '载入配置 model-a')).toBeVisible()
  await button(page, '清除非常用配置').click()
  await expect(page.getByRole('status').filter({ hasText: '已移除 1 项' })).toBeVisible()
  await save(page)
  const data = await persisted(page)
  expect(data.modelProfiles).toEqual([])
  expect(JSON.stringify(data)).not.toContain('placeholder')
  await send(page, '继续')
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('safe-summary')!))
  expect(calls[1]).toEqual({ baseUrl: local, hasCredential: true, history: 2 })
  await open(page)
  await button(page, '配置历史').click()
  await expect(page.getByText('暂未保存模型配置')).toBeVisible()
})
