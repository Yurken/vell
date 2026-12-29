import { expect, type Page } from '@playwright/test'
import type { Project, Workspace } from '../src/shared/model'

type Request = {
  sessionId: string
  prompt: string
  taskId: string
  history: { content: string }[]
  page?: unknown
}
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const question = (page: Page) => page.getByRole('textbox', { name: '询问 Vell', exact: true })
export const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('assistant-calls') ?? '[]') as Request[])
export async function project(page: Page) {
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  return page.evaluate(
    () =>
      new Promise<Project>((resolve, reject) => {
        const connection = indexedDB.open('vell-local')
        connection.onsuccess = () => {
          const read = connection.result.transaction('state').objectStore('state').get('workspace')
          read.onsuccess = () => {
            const data = JSON.parse(read.result.data) as Workspace
            connection.result.close()
            resolve(data.projects.find((item) => item.id === data.active)!)
          }
          read.onerror = () => reject(read.error)
        }
      }),
  )
}

export async function setup(page: Page, remote = false, failAt?: number) {
  await page.goto('/')
  await button(page, '模型设置').click()
  if (remote) await page.getByLabel('仅连接本机模型').uncheck()
  await page.getByLabel('服务地址').fill(remote ? 'https://mock.invalid/v1' : 'http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await button(page, '保存设置').click()
  await transport(page, failAt)
}

export async function transport(page: Page, failAt?: number) {
  await page.evaluate((failAt) => {
    const hooks = new Map<number, (event: unknown) => void>()
    let id = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (event: unknown) => void) {
          hooks.set(++id, fn)
          return id
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name !== 'start_assistant') throw Error(name)
          const { request } = args
          const calls = JSON.parse(sessionStorage.getItem('assistant-calls') ?? '[]') as Request[]
          calls.push(request)
          sessionStorage.setItem('assistant-calls', JSON.stringify(calls))
          const cb = hooks.get(args.onEvent.id)!
          let index = 0
          function emit(event: object) {
            cb({ index: index++, message: { ...request, ...event } })
          }
          emit({ type: 'started' })
          if (calls.length === failAt) {
            emit({ type: 'error', message: '合成失败' })
            cb({ index, end: true })
            return
          }
          if (request.page) emit({ type: 'tool', name: 'read_page' })
          emit({ type: 'delta', text: '合成回复 ' + calls.length })
          if (request.prompt !== '未报告') {
            emit({ type: 'usage', usage: { calls: 1, input: 9, output: 0 } })
            emit({ type: 'usage', usage: { calls: 2, input: 20, output: 3 } })
          }
          emit({ type: 'proposal', proposalId: request.taskId, text: '合成建议' })
          emit({ type: 'done' })
          cb({ index, end: true })
        },
      },
    })
  }, failAt)
}
export async function send(page: Page, text: string) {
  await question(page).fill(text)
  await question(page).press('Enter')
}
