import { test, expect, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { fillNote } from './noteEditor'
import { openComparison } from './openComparison'
import { mockPaperReads, type PaperRequest } from './assistantFixture'
const act = (p: Page, name: string) => p.getByRole('button', { name, exact: true }).click()
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name })
const quote = '按需询问时间范围或筛选标准，'
const open = async (p: Page) => {
  await p.getByText(/打开示例文献/).click()
  const num = p.locator('.rd-pagenum')
  await num.fill('7')
  await num.press('Enter')
  const first = p.locator('.rd-text span').filter({ hasText: quote }).first()
  await expect(first).toBeVisible()
  return first
}
async function show(p: Page) {
  await openComparison(p)
  await act(p, '从原文提取')
}
test('PDF 正文按页提取，本地选择原文与列名，确认后仍需核对并能准确回原句', async ({ page: p }) => {
  await p.goto('/')
  await open(p)
  await show(p)
  await act(p, '按页选择')
  const area = p.getByLabel('本页文字')
  await expect(area).toHaveValue(/时间范围/)
  await area.focus()
  await area.evaluate((el: HTMLTextAreaElement, text) => {
    const at = el.value.indexOf(text)
    if (at < 0) throw Error('未匹配原文')
    el.setSelectionRange(at, at + text.length)
  }, quote)
  await act(p, '选用选区')
  await act(p, '手动填表')
  const review = dialog(p, '填入对比表')
  await expect(review.locator('blockquote')).toHaveText(quote)
  await review.getByLabel('第 1 项列名').selectOption('dataset')
  await review.getByLabel('第 1 项内容').fill('时间范围与筛选标准')
  await review.getByLabel('选用第 1 项').check()
  await act(p, '填入空白项 · 1')
  await expect(p.locator('.lib-table')).toContainText('时间范围与筛选标准')
  await expect(p.getByRole('button', { name: '继续核对 · 1' })).toBeVisible()
  await p.locator('.lib-source .cite').first().click()
  await expect(p.locator('.rd-pagenum')).toHaveValue('7')
  await expect(p.locator('.rd-marks span').first()).toBeInViewport()
})
test('提取只发送勾选原句的位置且剔除未匹配项，跨重启核对后手改内容不会被再次覆盖', async ({ page: p }) => {
  await p.goto('/')
  await openModelSettings(p)
  await p.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await p.getByLabel('模型', { exact: true }).fill('test-local')
  await act(p, '保存设置')
  const text = await open(p)
  await text.selectText()
  await p.locator('.rd-popup').getByText('摘录', { exact: true }).click()
  await p.locator('#left .nav').filter({ hasText: '笔记' }).click()
  await fillNote(p, '私密观点不能发')
  await show(p)
  const range = dialog(p, '从原文提取')
  await range.getByRole('checkbox').first().check()
  await act(p, '交给 Vell')
  await expect(p.getByRole('button', { name: '工作范围 · 仅本轮资料' })).toBeVisible()
  await mockPaperReads(p)
  await p.evaluate(() => {
    let i = 0
    const fns = new Map<number, (event: unknown) => void>()
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (event: unknown) => void) {
          fns.set(++i, fn)
          return i
        },
        unregisterCallback(id: number) {
          fns.delete(id)
        },
        async invoke(cmd: string, args: { request: PaperRequest; onEvent: { id: number } }) {
          if (cmd === 'assistant_workspace_reply') return window.paperReads.reply(args)
          if (cmd !== 'start_assistant') throw Error(cmd)
          const { request, onEvent } = args
          sessionStorage.setItem('matrix-test', JSON.stringify(request))
          const callback = fns.get(onEvent.id)!
          let index = 0
          const emit = (event: object) => callback({ index: index++, message: { ...request, ...event } })
          emit({ type: 'started' })
          const [read] = await window.paperReads.run(request, emit)
          emit({
            type: 'delta',
            text: 'E1｜方法｜先界定范围｜' + read.text + '\nE2｜数据集｜编造的结果｜无法找到原句',
          })
          emit({ type: 'done' })
          callback({ index, end: true })
        },
      },
    })
  })
  await act(p, '发送')
  const preview = dialog(p, '发送预览')
  await expect(preview).toContainText('不附带历史对话')
  await expect(preview).not.toContainText('私密观点不能发')
  await act(p, '确认发送')
  const reviewButton = p.getByRole('button', { name: '核对对比项 · 1' })
  await expect(reviewButton).toBeVisible()
  const req = await p.evaluate(() => JSON.parse(sessionStorage.getItem('matrix-test')!))
  expect(req.tools).toBe(true)
  expect(req.readOnly).toBe(true)
  expect(req.locationCount).toBe(1)
  expect(req.matrix).toBeUndefined()
  expect(req.mcpEnabled).toBeUndefined()
  expect(req.history).toEqual([])
  expect(JSON.stringify(req)).not.toContain(quote)
  expect(JSON.parse(req.prompt.split('\n').at(-1)!)).toMatchObject([
    { id: 'L1', code: 'E1', title: '文献 1', page: 7, selection: true },
  ])
  expect(req.prompt).not.toMatch(/私密观点不能发|paperId|\.pdf|Vell 科研工作区/)
  await expect(p.locator('.save-state')).toHaveText('已保存到本机')
  await p.reload()
  await reviewButton.click()
  const review = dialog(p, '填入对比表')
  await expect(review).toContainText('已跳过 1 行')
  await review.getByLabel('第 1 项内容').fill('作者补写的范围')
  await review.getByLabel('选用第 1 项').check()
  await act(p, '填入空白项 · 1')
  await expect(p.locator('.lib-table')).toContainText('作者补写的范围')
  await reviewButton.click()
  await expect(review.getByLabel('选用第 1 项')).toBeDisabled()
  await expect(review).toContainText('保留现有记录')
})
