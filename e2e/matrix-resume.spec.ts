import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { openComparison } from './openComparison'

const button = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })
const modal = (page: Page, name = '从原文提取') => page.getByRole('dialog', { name, exact: true })
const question = (page: Page) => page.getByLabel('询问 Vell', { exact: true })
const first = '按需询问时间范围或筛选标准，'
const second = '为什么选这个参数？'
const saved = (page: Page) => expect(page.locator('#left .save-state')).toHaveText('已保存到本机')

async function openPair(page: Page) {
  const pdf = await readFile('docs/vell-research-plan.pdf')
  await page
    .locator('input[accept*="pdf" i]')
    .first()
    .setInputFiles([
      { name: '来源甲.pdf', mimeType: 'application/pdf', buffer: pdf },
      {
        name: '来源乙.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.concat([pdf, Buffer.from('\n% Copy\n')]),
      },
    ])
  await expect(page.locator('.lib-entry')).toHaveCount(2)
  await openComparison(page)
  await button(page, '从原文提取').click()
  const capture = modal(page)
  await button(capture, '按页选择').click()
  return capture
}
async function pick(capture: Locator, n: string, quote: string) {
  await capture.getByLabel('提取页码').fill(n)
  const page = capture.getByLabel('本页文字')
  await expect(page).toHaveValue(new RegExp(quote))
  await page.evaluate((node: HTMLTextAreaElement, text) => {
    const start = node.value.indexOf(text)
    node.focus()
    node.setSelectionRange(start, start + text.length)
  }, quote)
  await button(capture, '选用选区').click()
}
test('多篇选材按文献保留页码，支持对照定位，取消交接后可显式续选且重启无未发材料', async ({ page }) => {
  await page.goto('/')
  await question(page).fill('先整理实验设计')
  const capture = await openPair(page)
  const papers = capture.getByLabel('选择对比文献')
  await pick(capture, '7', first)
  await papers.selectOption({ index: 1 })
  await pick(capture, '8', second)
  await papers.selectOption({ index: 0 })
  await expect(capture.getByLabel('提取页码')).toHaveValue('7')
  await expect(papers.locator('option').last()).toContainText('第 8 页可提取')
  await button(capture, '原文对照').click()
  const compare = modal(page, '原文对照')
  await expect(compare.locator('blockquote')).toHaveText([first, second])
  await button(compare, '定位 E2 · 第 8 页').click()
  await expect(capture.getByLabel('提取页码')).toHaveValue('8')
  await expect(capture.getByLabel('本页文字')).toHaveValue(new RegExp(second))
  await button(capture, '关闭').click()
  await button(page, '从原文提取').click()
  await expect(button(capture, '交给 Vell')).toBeDisabled()
  await button(capture, '继续上次选材 · 2 条').click()
  await expect(capture.getByLabel('提取页码')).toHaveValue('8')
  await button(capture, '交给 Vell').click()
  await button(page, '保留原稿').click()
  await expect(question(page)).toHaveValue('先整理实验设计')
  await button(page, '从原文提取').click()
  await button(capture, '继续上次选材 · 2 条').click()
  await expect(capture.locator('.capture-chosen summary')).toHaveCount(2)
  await button(capture, '关闭').click()
  await saved(page)
  await page.reload()
  await button(page, '从原文提取').click()
  await expect(capture.getByText(/继续上次选材/)).toHaveCount(0)
  await expect(button(capture, '交给 Vell')).toBeDisabled()
})

type Request = { prompt: string; tools: boolean; history: unknown[]; page?: unknown; locationCount?: number }
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('matrix-resume') ?? '[]') as Request[])
async function failRequests(page: Page) {
  await page.evaluate(() => {
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback() {
          return 1
        },
        unregisterCallback() {},
        async invoke(name: string, { request }: { request: Request }) {
          if (name !== 'start_assistant') throw Error(name)
          const calls = JSON.parse(sessionStorage.getItem('matrix-resume') ?? '[]') as Request[]
          sessionStorage.setItem('matrix-resume', JSON.stringify([...calls, request]))
          throw '本次连接中断'
        },
      },
    })
  })
}
test('失败消息重启后仍可重选，重发只包含再次确认的单篇原句位置，历史和原问题均隔离', async ({ page }) => {
  await page.goto('/')
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('test-local')
  await button(page, '保存设置').click()
  const capture = await openPair(page)
  await pick(capture, '7', first)
  await capture.getByLabel('选择对比文献').selectOption({ index: 1 })
  await pick(capture, '8', second)
  await button(capture, '交给 Vell').click()
  await failRequests(page)
  await button(page, '发送').click()
  await button(page, '确认发送').click()
  await expect(button(page, '重新选材')).toBeVisible()
  await saved(page)
  await page.reload()
  await button(page, '重新选材').click()
  await expect(capture.locator('.capture-chosen summary')).toHaveCount(2)
  await button(capture, '移除 E1').click()
  await button(capture, '交给 Vell').click()
  await failRequests(page)
  await button(page, '发送').click()
  await expect(modal(page, '发送预览')).toContainText('不附带历史对话')
  expect(await calls(page)).toHaveLength(1)
  await button(page, '确认发送').click()
  await expect(page.getByRole('button', { name: '重新选材', exact: true })).toHaveCount(2)
  const requests = await calls(page)
  expect(requests).toHaveLength(2)
  expect(requests[0].locationCount).toBe(2)
  expect(requests[1].locationCount).toBe(1)
  expect(JSON.parse(requests[0].prompt.split('\n').at(-1)!)).toMatchObject([
    { id: 'L1', code: 'E1', title: '文献 1', page: 7, selection: true },
    { id: 'L2', code: 'E2', title: '文献 2', page: 8, selection: true },
  ])
  expect(JSON.parse(requests[1].prompt.split('\n').at(-1)!)).toMatchObject([
    { id: 'L1', code: 'E1', title: '文献 1', page: 8, selection: true },
  ])
  expect(JSON.stringify(requests)).not.toContain(first)
  expect(JSON.stringify(requests)).not.toContain(second)
  expect(requests[1].prompt).not.toMatch(/来源甲|来源乙|paperId/)
  expect(requests[1].tools).toBe(true)
  expect(requests[1]).not.toHaveProperty('matrix')
  expect(requests[1]).not.toHaveProperty('mcpEnabled')
  expect(requests[1].history).toEqual([])
  expect(requests[1].page).toBeUndefined()
})

test('一篇原件缺失时显示实际状态，其他篇已选原文仍可核对和手动填表', async ({ page }) => {
  await page.goto('/')
  const capture = await openPair(page)
  const papers = capture.getByLabel('选择对比文献')
  await pick(capture, '7', first)
  const id = await papers.locator('option').last().getAttribute('value')
  // Simulate a missing second PDF in this test's isolated browser storage.
  await page.evaluate(
    (key) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('vell-local')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const tx = db.transaction('papers', 'readwrite')
          tx.onabort = () => reject(tx.error)
          tx.oncomplete = () => {
            db.close()
            resolve()
          }
          tx.objectStore('papers').delete(key)
        }
      }),
    id!,
  )
  await papers.selectOption({ index: 1 })
  await expect(capture.getByText(/原件缺失或文件校验失败/)).toBeVisible()
  await expect(papers.locator('option:checked')).toContainText('原件不可用')
  await expect(capture.getByLabel('提取页码')).toHaveCount(0)
  await button(capture, '手动填表').click()
  const review = modal(page, '填入对比表')
  await expect(review.locator('blockquote')).toHaveText(first)
  await button(review, '取消').click()
  await papers.selectOption({ index: 0 })
  await expect(capture.getByLabel('提取页码')).toHaveValue('7')
  await expect(capture.getByLabel('本页文字')).toHaveValue(new RegExp(first))
  await button(capture, '关闭').click()
  await button(page, '从原文提取').click()
  const clear = button(capture, '清除上次选材')
  await expect(clear).toBeVisible()
  const position = await clear.boundingBox()
  await expect(capture.getByLabel('本页文字')).toHaveValue(new RegExp(first))
  const loaded = await clear.boundingBox()
  expect(Math.abs(position!.y - loaded!.y)).toBeLessThan(2)
  await clear.click()
  await expect(clear).toHaveCount(0)
  await expect(capture.getByText(/继续上次选材/)).toHaveCount(0)
  await button(capture, '关闭').click()
  await button(page, '从原文提取').click()
  await expect(capture.getByText(/继续上次选材/)).toHaveCount(0)
})
