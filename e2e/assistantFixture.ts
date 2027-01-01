import { expect, type Locator, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import type { Project, Workspace } from '../src/shared/model'

type Request = {
  sessionId: string
  prompt: string
  taskId: string
  history: { content: string }[]
  images?: string[]
  workspace?: unknown
  mcpEnabled?: boolean
  page?: unknown
  locationCount?: number
  materialCount?: number
}

export type PaperRequest = Pick<Request, 'taskId' | 'locationCount' | 'materialCount' | 'workspace'>
type PageRead = { id: string; page: number; text: string; nextOffset?: number | null }
type ToolReply = { taskId: string; id: string; ok: boolean; result: PageRead }

declare global {
  interface Window {
    paperReads: {
      reply: (data: unknown) => void
      run: (request: PaperRequest, emit: (event: object) => void) => Promise<PageRead[]>
    }
  }
}

// The mock host must receive the selected text through a round trip, just as
// the native tool does. Merely offering a location never counts as reading it.
export async function mockPaperReads(page: Page) {
  await page.evaluate(() => {
    let receive: (reply: ToolReply) => void
    window.paperReads = {
      reply: (data) => receive(data as ToolReply),
      async run({ taskId, locationCount = 0, materialCount = 0, workspace }, emit) {
        const pages = []
        const study = (workspace as { study?: { paper: number; start: number; count: number } } | undefined)
          ?.study
        if (study) {
          const name = 'read_paper'
          const alias = 'paper:' + study.paper
          for (let page = study.start; page < study.start + study.count; page++) {
            let offset = 0
            let text = ''
            for (;;) {
              const id = 'file-' + page + '-' + offset
              const reply = await new Promise<ToolReply>((resolve) => {
                receive = resolve
                emit({ type: 'workspace_call', id, name, arguments: { id: alias, page, offset } })
              })
              if (
                !reply.ok ||
                reply.id !== id ||
                reply.taskId !== taskId ||
                reply.result.id !== alias ||
                reply.result.page !== page
              )
                throw Error('未收到对应文献页')
              text += reply.result.text
              emit({ type: 'workspace_result', id, name, ok: true })
              if (!reply.result.nextOffset) break
              offset = reply.result.nextOffset
            }
            pages.push({ id: alias, page, text })
          }
          return pages
        }
        for (const [name, prefix, count] of [
          ['read_location', 'L', locationCount],
          ['read_material', 'M', materialCount],
        ] as const) {
          for (let i = 1; i <= count; i++) {
            const location = prefix + i
            let offset = 0
            for (;;) {
              const id = 'read-' + location + '-' + offset
              const reply = await new Promise<ToolReply>((resolve) => {
                receive = resolve
                emit({ type: 'workspace_call', id, name, arguments: { id: location, offset } })
              })
              if (!reply.ok || reply.id !== id || reply.taskId !== taskId || reply.result.id !== location)
                throw Error('未收到指定资料')
              pages.push(reply.result)
              emit({ type: 'workspace_result', id, name, ok: true })
              if (!reply.result.nextOffset) break
              offset = reply.result.nextOffset
            }
          }
        }
        return pages
      },
    }
  })
}

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const question = (page: Page) => page.getByRole('textbox', { name: 'Vell 任务说明', exact: true })
// Synthetic clipboard events never replace the developer's system clipboard.
export async function pastePictures(input: Locator, count = 1, mime = 'image/png') {
  await input.focus()
  return input.evaluate(
    async (el, { count, mime }) => {
      const data = new DataTransfer()
      data.setData('text/plain', '剪贴板的备用文字')
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      for (let i = 0; i < count; i++) {
        ctx.fillStyle = ['#2e655d', '#d08855', '#28374d', '#d2bd76'][i % 4]
        ctx.fillRect(0, 0, 300, 150)
        // WebKit 的 canvas 不支持编码 WebP，会返回 PNG。使用真实的 4 × 4 WebP 样本。
        const blob =
          mime === 'image/webp'
            ? Uint8Array.from(
                atob('UklGRjIAAABXRUJQVlA4ICYAAABwAQCdASoEAAQAAUAmJZgCdAFAAAD+8Pocm7Dv/4D+Jf2BYgAAAA=='),
                (c) => c.charCodeAt(0),
              )
            : await new Promise<Blob>((resolve) => canvas.toBlob((v) => resolve(v!), mime))
        data.items.add(new File([blob], 'image', { type: mime }))
      }
      return !el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    },
    { count, mime },
  )
}
export const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('assistant-calls') ?? '[]') as Request[])
export const reads = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('assistant-reads') ?? '[]') as PageRead[])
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
  await connectAgent(page, remote, failAt)
}

export async function completedMaterials(page: Page, turn = 1) {
  await expect(page.locator('.exchange').last()).toContainText('合成回复 ' + turn)
  const request = (await calls(page))[turn - 1]
  expect(request.history).toEqual([])
  expect(request.workspace).toBeUndefined()
  const material = await reads(page)
  expect(material.length).toBeGreaterThan(0)
  for (const item of material) {
    if (item.text.length > 5) expect(request.prompt).not.toContain(item.text)
  }
  return material.map((item) => item.text).join('\n')
}

export async function connectAgent(page: Page, remote = false, failAt?: number) {
  await openModelSettings(page)
  if (remote) await page.getByLabel('仅连接本机模型').uncheck()
  await page.getByLabel('服务地址').fill(remote ? 'https://mock.invalid/v1' : 'http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await button(page, '保存设置').click()
  await transport(page, failAt)
}

export async function transport(page: Page, failAt?: number) {
  await mockPaperReads(page)
  await page.evaluate((failAt) => {
    const hooks = new Map<number, (event: unknown) => void>()
    let id = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback(fn: (event: unknown) => void) {
          hooks.set(++id, fn)
          return id
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name.startsWith('plugin:event|')) return ++id
          if (name === 'assistant_folder') return null
          if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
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
          const pages = await window.paperReads.run(request, emit)
          sessionStorage.setItem('assistant-reads', JSON.stringify(pages))
          const translated = request.prompt.includes('按 PDF 页码逐段翻译')
          emit({
            type: 'delta',
            text: translated
              ? pages.map((p) => '【第 ' + p.page + ' 页】\n译文 ' + p.page).join('\n')
              : '合成回复 ' + calls.length,
          })
          if (request.prompt !== '未报告') {
            emit({ type: 'usage', usage: { calls: 1, input: 9, output: 0 } })
            emit({ type: 'usage', usage: { calls: 2, input: 20, output: 3 } })
          }
          if (!('readOnly' in request && request.readOnly))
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
