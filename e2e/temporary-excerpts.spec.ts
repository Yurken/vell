import { mockPaperReads } from './assistantFixture'
import { openSkill } from './openSkill'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { expectNote } from './noteEditor'
import { resolve } from 'node:path'
import type { Workspace } from '../src/shared/model'
const file = resolve('docs/vell-research-plan.pdf')
const button = (p: Locator | Page, name: string) => p.getByRole('button', { name, exact: true })
const modal = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const quote = '按需询问时间范围或筛选标准，'
const result = 'Ask for the date range or filtering criteria as needed.'
const typed = '项目中的私人草稿'

async function inspect(page: Page) {
  await expect(page.locator('#left .save-state')).toHaveText('已保存到本机')
  return page.evaluate(
    () =>
      new Promise<{ w: Workspace; count: number }>((yes, no) => {
        const open = indexedDB.open('vell-local')
        open.onerror = () => no(open.error)
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction(['state', 'papers'])
          const req = tx.objectStore('state').get('workspace')
          const count = tx.objectStore('papers').count()
          tx.onabort = () => no(tx.error)
          tx.oncomplete = () => {
            db.close()
            yes({ w: JSON.parse(req.result.data) as Workspace, count: count.result })
          }
        }
      }),
  )
}
async function start(page: Page, model = false) {
  await page.goto('/')
  await button(page.locator('#left'), '文献库').click()
  if (model) {
    await openModelSettings(page)
    await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
    await page.getByLabel('模型', { exact: true }).fill('test-preview')
    await button(page, '保存设置').click()
    await page.locator('#question').fill(typed)
  }
  await openSkill(page, '临时阅读')
  const d = modal(page, '临时阅读')
  await d.getByLabel('选择临时 PDF').setInputFiles(file)
  await expect(d.locator('.rd-sheet[aria-current=page] canvas')).toBeVisible()
  const field = d.getByLabel('页码', { exact: true })
  await field.fill('7')
  await field.press('Enter')
  const words = d.locator('.rd-text span').filter({ hasText: quote }).first()
  await expect(words).toBeVisible()
  return {
    d,
    select: async (name: string) => {
      await words.selectText()
      await button(d.locator('.rd-selection'), name).click()
    },
  }
}
type Request = {
  taskId: string
  sessionId: string
  projectId: string
  history: unknown[]
  tools: boolean
  page?: unknown
  prompt: string
}
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('mock-requests') ?? '[]') as Request[])
async function channel(page: Page, wait = false) {
  await mockPaperReads(page)
  await page.evaluate(
    ({ result, wait }) => {
      const callbacks = new Map<number, (data: unknown) => void>()
      let next = 0
      let cancel: () => void
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          transformCallback(fn: (data: unknown) => void) {
            callbacks.set(++next, fn)
            return next
          },
          unregisterCallback(id: number) {
            callbacks.delete(id)
          },
          async invoke(name: string, args: { request: Request; taskId: string; onEvent: { id: number } }) {
            if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
            if (name === 'stop_assistant') {
              sessionStorage.setItem('stopped', args.taskId)
              return cancel()
            }
            if (name !== 'start_assistant') throw Error(name)
            const { request } = args
            const sent = JSON.parse(sessionStorage.getItem('mock-requests') ?? '[]') as Request[]
            sent.push(request)
            sessionStorage.setItem('mock-requests', JSON.stringify(sent))
            const callback = callbacks.get(args.onEvent.id)!
            let index = 0
            function send(event: object) {
              callback({ index: index++, message: { ...request, ...event } })
            }
            send({ type: 'started' })
            const read = await window.paperReads.run(request, send)
            sessionStorage.setItem('preview-reads', JSON.stringify(read))
            send({ type: 'delta', text: result })
            send({ type: 'usage', usage: { calls: 1, input: 19, output: 8 } })
            if (wait)
              return new Promise<void>((done) => {
                cancel = () => {
                  send({ type: 'cancelled' })
                  done()
                }
              })
            send({ type: 'done' })
            callback({ index, end: true })
          },
        },
      })
    },
    { result, wait },
  )
}

function drawing() {
  const stream = '0.9 0.9 0.9 rg 50 125 200 120 re f\n0.2 0.3 0.6 rg 75 145 150 65 re f\n'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 300 300] /Contents 4 0 R >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
  ]
  let pdf = '%PDF-1.4\n'
  const entries = ['0000000000 65535 f ']
  for (const [index, body] of objects.entries()) {
    entries.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += index + 1 + ' 0 obj\n' + body + '\nendobj\n'
  }
  const xref = pdf.length
  pdf +=
    'xref\n0 5\n' +
    entries.join('\n') +
    '\ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return { name: 'drawing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) }
}

test('无模型可摘录，未保留时关闭、更换与桌面退出均有保护，丢弃不落盘', async ({ page }) => {
  const { d, select } = await start(page)
  await select('翻译')
  const translate = modal(page, '翻译选区')
  await expect(translate).toContainText('尚未连接模型')
  await button(translate, '摘录原文').click()
  await expect(button(d, '临时摘录 · 1')).toBeVisible()
  await select('已摘录')
  const review = modal(page, '临时摘录')
  await expect(review).toContainText(quote)
  await button(review, '第 7 页').click()
  await expect(d.locator('.rd-marks span').first()).toBeVisible()
  expect(
    await page.evaluate(() => window.dispatchEvent(new Event('vell-request-close', { cancelable: true }))),
  ).toBe(false)
  await button(page, '继续阅读').click()
  await button(d, '关闭').click()
  await button(page, '继续阅读').click()
  const input = d.getByLabel('选择临时 PDF')
  await input.setInputFiles(drawing())
  await button(page, '继续阅读').click()
  await expect(button(d, '临时摘录 · 1')).toBeVisible()
  await input.setInputFiles(drawing())
  await button(page, '放弃并更换').click()
  await expect(d).toContainText('本页没有可选文字')
  await expect(button(d, '临时摘录 · 1')).toHaveCount(0)
  await expect(button(d, '保留到项目')).toBeEnabled()
  await button(d, '关闭').click()
  const { w, count } = await inspect(page)
  expect(count).toBe(0)
  expect(w.projects[0].notes).toHaveLength(0)
})

test('翻译仅在确认后发送选区，保留所选译文到新项目，重启后回到原文', async ({ page }) => {
  const { d, select } = await start(page, true)
  const original = await inspect(page)
  const before = original.w.projects[0]
  await channel(page)
  await select('摘录')
  await select('翻译')
  const t = modal(page, '翻译选区')
  await expect(t).toContainText('本机模型')
  await expect(t).toContainText('http://127.0.0.1:11434/v1')
  await expect(t).toContainText(quote)
  await button(t, '取消').click()
  expect(await calls(page)).toHaveLength(0)
  await select('翻译')
  await t.getByLabel('目标语言').selectOption('英语')
  await button(t, '确认翻译').click()
  await expect(t).toContainText('译文已加入临时摘录')
  await expect(t).toContainText(result)
  const sent = await calls(page)
  expect(sent).toHaveLength(1)
  expect(sent[0].projectId).not.toBe(before.id)
  expect(sent[0].sessionId).not.toBe(before.sessionId)
  expect(sent[0].history).toEqual([])
  expect(sent[0].tools).toBe(true)
  expect(sent[0].page).toBeUndefined()
  expect(sent[0].prompt).toContain('英语')
  expect(sent[0].prompt).not.toContain(quote)
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('preview-reads')!)[0].text)).toBe(quote)
  expect(JSON.stringify(sent)).not.toMatch(/vell-research-plan|项目中的私人草稿|我的研究/)
  await button(t, '完成').click()
  // The mock emulates the model channel only. Project switching and PDF
  // persistence must use the browser environment that opened this preview.
  await page.evaluate(() => {
    Object.assign(window, { isTauri: false })
  })
  expect(await inspect(page)).toEqual(original)
  await d.getByLabel('目标项目').selectOption('')
  await d.getByLabel('新项目名称').fill('译文项目')
  await button(d, '保留到项目').click()
  const review = modal(page, '临时摘录')
  await expect(review).toContainText('译文项目')
  await review.getByLabel('选择第 2 条摘录').check()
  await button(review, '保留 PDF 和所选摘录').click()
  await button(page, '继续选择').click()
  await button(review, '保留 PDF 和所选摘录').click()
  await button(page, '确认保留').click()
  await expect(d).toHaveCount(0)
  await expect(page.locator('.proj')).toContainText('译文项目')
  const { w, count } = await inspect(page)
  expect(count).toBe(1)
  expect(w.projects.find((p) => p.id === before.id)).toEqual(before)
  const p = w.projects.find((p) => p.id === w.active)!
  expect(p.messages).toEqual([])
  expect(p.notes).toHaveLength(1)
  expect(p.notes[0]).toMatchObject({ text: result, source: { paperId: p.papers[0].id, page: 7, quote } })
  expect(JSON.stringify(w)).not.toContain(sent[0].taskId)
  await page.reload()
  await page.locator('#left .nav').filter({ hasText: '笔记' }).click()
  await expectNote(page, result)
  await page.locator('#middle .cite').first().click()
  await expect(page.locator('#middle .rd-pagenum')).toHaveValue('7')
  await expect(page.locator('#middle .rd-marks span').first()).toBeVisible()
})

test('撤销翻译不带入部分结果，另一次翻译使用新会话，丢弃后项目不变', async ({ page }) => {
  const { d, select } = await start(page, true)
  const original = await inspect(page)
  await channel(page, true)
  await select('翻译')
  const t = modal(page, '翻译选区')
  await button(t, '确认翻译').click()
  await button(t, '停止翻译').click()
  await expect(t).toContainText('任务已停止')
  expect(await page.evaluate(() => sessionStorage.getItem('stopped'))).toBe((await calls(page))[0].taskId)
  await button(t, '取消').click()
  await expect(d).not.toContainText('临时摘录')
  await channel(page)
  await select('翻译')
  await button(t, '确认翻译').click()
  await button(t, '完成').click()
  const sent = await calls(page)
  expect(sent[0].sessionId).not.toBe(sent[1].sessionId)
  expect(sent[0].projectId).not.toBe(sent[1].projectId)
  await page.evaluate(() => {
    Object.assign(window, { isTauri: false })
  })
  await page.keyboard.press('Escape')
  await button(page, '放弃并关闭').click()
  await expect(d).toHaveCount(0)
  expect(await inspect(page)).toEqual(original)
})
