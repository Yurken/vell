import { expect, test, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { resolve } from 'node:path'
import { mockPaperReads } from './assistantFixture'

type Request = { taskId: string; prompt: string; history: unknown[]; page?: unknown; locationCount?: number }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('requests') ?? '[]') as Request[])

async function mock(page: Page, mode: 'done' | 'error' | 'wait' | 'partial' = 'done') {
  await mockPaperReads(page)
  await page.evaluate((mode) => {
    const status = mode === 'partial' ? 'done' : mode
    const callbacks = new Map<number, (data: unknown) => void>()
    let n = 0
    let cancel: () => void
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (data: unknown) => void) {
          callbacks.set(++n, fn)
          return n
        },
        unregisterCallback(id: number) {
          callbacks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
          if (name === 'stop_assistant') return cancel()
          if (name !== 'start_assistant') throw Error(name)
          const { request } = args
          const sent = JSON.parse(sessionStorage.getItem('requests') ?? '[]') as Request[]
          sent.push(request)
          sessionStorage.setItem('requests', JSON.stringify(sent))
          const callback = callbacks.get(args.onEvent.id)!
          let index = 0
          function emit(event: object) {
            callback({ index: index++, message: { ...request, ...event } })
          }
          const outline = request.prompt.includes('实验复现提纲')
          emit({ type: 'started' })
          const reads = mode === 'partial' ? { ...request, locationCount: 1 } : request
          const pages = await window.paperReads.run(reads, emit)
          sessionStorage.setItem('study-reads', JSON.stringify(pages.map((p) => p.text)))
          emit({
            type: 'delta',
            text: outline
              ? '第 7 页记录数据划分，第 8 页核对评价指标。随机种子待确认。'
              : sent.length === 1 && request.prompt === '上轮私密问题'
                ? '私人备注'
                : '【第 7 页】\n译文七\n',
          })
          if (status === 'wait')
            return new Promise<void>((done) => {
              cancel = () => {
                emit({ type: 'cancelled' })
                done()
              }
            })
          if (status === 'done' && !outline && request.prompt !== '上轮私密问题')
            emit({ type: 'delta', text: '【第 8 页】\n译文八' })
          emit({ type: status, message: status === 'error' ? '合成中断' : '' })
          callback({ index, end: true })
        },
      },
    })
  }, mode)
}

async function prepare(page: Page) {
  await button(page, '研读文献').click()
  const scope = dialog(page, '研读文献')
  await scope.getByLabel('起始页').fill('7')
  await scope.getByLabel('页数').selectOption('2')
  await button(page, '翻译').click()
  await scope.getByLabel('目标语言').selectOption('英语')
  await expect(scope.locator('details')).toHaveCount(2)
  const texts = await scope.locator('details > div').allTextContents()
  await button(page, '交给 Vell').click()
  await expect(page.locator('#question')).toHaveValue(/翻译为英语/)
  await expect(button(page, '工作范围 · 仅本轮资料')).toBeVisible()
  return texts
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('mock-study')
  await button(page, '保存设置').click()
  await page
    .locator('input[type=file][accept*="pdf" i]')
    .setInputFiles(resolve('docs/vell-research-plan.pdf'))
  await expect(page.locator('.rd-sheet canvas').first()).toBeVisible()
})

test('研读只发送预览页的位置，手动保留、逐页核对、删除对话后仍能打开', async ({ page }) => {
  await mock(page)
  await page.locator('#question').fill('上轮私密问题')
  await button(page, '发送').click()
  await expect(page.locator('.exchange')).toContainText('私人备注')
  const pages = await prepare(page)
  await button(page, '本次资料').click()
  const scope = dialog(page, '本次资料')
  await expect(scope).toContainText('不附带历史对话')
  await expect(scope).toContainText('先发送文献位置')
  await scope.getByRole('button', { name: '取消', exact: true }).click()
  await button(page, '本次资料').click()
  await expect(scope).toContainText('不附带历史对话')
  await button(page, '确认范围').click()
  expect(await calls(page)).toHaveLength(1)
  await button(page, '发送').click()
  await expect(button(page, '保留研读')).toBeVisible()
  await expect(button(page, '工作范围 · 当前项目')).toBeVisible()
  const request = (await calls(page))[1]
  expect(request.history).toEqual([])
  expect(request.page).toBeUndefined()
  expect(request).not.toHaveProperty('study')
  expect(request.prompt).not.toContain('私人备注')
  expect(request.locationCount).toBe(2)
  expect(request).not.toHaveProperty('corpus')
  for (const text of pages) expect(request.prompt).not.toContain(JSON.stringify(text).slice(1, -1))
  expect(JSON.parse(request.prompt.split('\n').at(-1)!)).toEqual([
    { id: 'L1', title: expect.any(String), page: 7 },
    { id: 'L2', title: expect.any(String), page: 8 },
  ])
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('study-reads')!))).toEqual(pages)
  await button(page, '研读文献').click()
  await expect(dialog(page, '研读文献')).not.toContainText('已保留')
  await dialog(page, '研读文献').getByRole('button', { name: '取消', exact: true }).click()
  await button(page, '保留研读').click()
  await button(page, '打开研读').click()
  const comparison = dialog(page, '研读对照')
  await expect(comparison).toContainText('翻译 · 英语 · 第 7–8 页')
  await expect(comparison.locator('.rd-study-body')).toHaveText('译文七')
  await comparison.getByLabel('查看来源页').selectOption('8')
  await expect(comparison.locator('.rd-study-body')).toHaveText('译文八')
  await comparison.getByRole('button', { name: '关闭', exact: true }).click()
  await button(page, '对话记录').click()
  await button(page, '清空项目对话').click()
  await button(page, '确认删除').click()
  await expect(dialog(page, '对话记录')).toContainText('暂无对话')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.locator('.exchange')).toHaveCount(0)
  await button(page, '研读文献').click()
  await button(page, '已保留 · 1').click()
  await dialog(page, '研读记录')
    .getByRole('button', { name: /mock-study/ })
    .click()
  await expect(comparison.locator('.rd-study-body')).toHaveText('译文七')
})

test('改动问题、删减材料或重试，均不沿用研读授权', async ({ page }) => {
  await mock(page)
  await prepare(page)
  await page.locator('#question').fill('改成比较')
  await button(page, '发送').click()
  await expect(button(page, '重试')).toHaveCount(1)
  await prepare(page)
  await page
    .locator('.assistant-files')
    .getByRole('button', { name: /移除 .*第 8 页/ })
    .click()
  await button(page, '发送').click()
  await expect(button(page, '重试')).toHaveCount(2)
  await button(page, '重试').last().click()
  await expect(page.locator('.assistant-files')).toHaveCount(0)
  await button(page, '发送').click()
  await expect(button(page, '重试')).toHaveCount(3)
  await expect(button(page, '保留研读')).toHaveCount(0)
  const requests = await calls(page)
  expect(requests[0].locationCount).toBe(2)
  expect(requests[1].locationCount).toBe(1)
  expect(requests[2].locationCount).toBeUndefined()
  expect(requests[2].prompt).not.toContain('参考材料')
})

test('模型仅读取第一页时，返回两页译文也不能保留为研读', async ({ page }) => {
  await mock(page, 'partial')
  const texts = await prepare(page)
  await button(page, '发送').click()
  await expect(page.locator('.exchange')).toContainText('译文八')
  await expect(page.locator('.exchange')).toContainText('模型未读完指定原文')
  expect((await calls(page))[0].locationCount).toBe(2)
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('study-reads')!))).toEqual([texts[0]])
  await expect(button(page, '保留研读')).toHaveCount(0)
})

test('中断和停止的部分译文不能保留', async ({ page }) => {
  await mock(page, 'error')
  await prepare(page)
  await button(page, '发送').click()
  await expect(page.locator('.exchange')).toContainText('合成中断')
  await mock(page, 'wait')
  await prepare(page)
  await button(page, '发送').click()
  await expect(page.locator('.exchange').last()).toContainText('译文七')
  await expect(button(page, '保留研读')).toHaveCount(0)
  await button(page, '停止').click()
  await expect(page.locator('.exchange').last()).toContainText('任务已停止')
  await expect(button(page, '保留研读')).toHaveCount(0)
  const exchanges = page.locator('.exchange')
  await expect(exchanges.getByRole('button', { name: '重试' })).toHaveCount(2)
  await expect(
    exchanges.getByRole('button', { name: /用于文稿|存为笔记|存为项目记忆|预览插入|添加到研究计划/ }),
  ).toHaveCount(0)
})

test('移除原文后拒绝发送暂存页，恢复同一文献才允许保留并跨模块打开', async ({ page }) => {
  await mock(page)
  await prepare(page)
  await button(page, '发送').click()
  await expect(button(page, '保留研读')).toBeVisible()
  await prepare(page)
  const library = page.locator('#left .nav').filter({ hasText: '文献库' }).first()
  await library.click()
  await button(page, '编辑文献信息').click()
  await button(page, '从项目移除').click()
  await button(page, '确认移除').click()
  await expect(button(page, '保留研读')).toHaveCount(0)
  await button(page, '发送').click()
  await expect(page.getByText('研读文献已移除，请恢复文献或移除对应资料')).toBeVisible()
  expect(await calls(page)).toHaveLength(1)
  await button(page, '恢复已移除的文献').click()
  await button(page, '恢复并定位').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await button(page, '保留研读').click()
  await library.click()
  await button(page, '打开研读').click()
  await expect(dialog(page, '研读对照').locator('.rd-study-body')).toHaveText('译文七')
})

test('复现提纲指定页后筹备实验，取消无副作用，往返恢复对应页，计划中不作为结果', async ({ page }) => {
  await mock(page)
  await button(page, '研读文献').click()
  const preview = dialog(page, '研读文献')
  await preview.getByLabel('起始页').fill('7')
  await preview.getByLabel('页数').selectOption('2')
  await preview.getByRole('button', { name: '复现提纲' }).click()
  await expect(preview.getByRole('button', { name: '复现提纲' })).toHaveAttribute('aria-pressed', 'true')
  await button(page, '交给 Vell').click()
  await button(page, '发送').click()
  await button(page, '保留研读').click()
  await button(page, '打开研读').click()
  const comparison = dialog(page, '研读对照')
  await expect(button(page, '筹备实验')).toBeDisabled()
  await comparison.getByLabel('对应页', { exact: true }).selectOption('8')
  await button(page, '筹备实验').click()
  const form = dialog(page, '筹备实验')
  await expect(form.getByLabel('实验状态')).toHaveValue('计划中')
  await expect(form.getByLabel('实验状态')).toBeDisabled()
  await expect(form.getByRole('textbox', { name: '参数', exact: true })).toHaveValue(/随机种子待确认/)
  await expect(form.getByLabel('预期结果')).toHaveValue('')
  await form.locator('summary').click()
  await expect(form.getByLabel('论文报告值')).toHaveValue('')
  await form.getByRole('button', { name: '取消' }).click()
  await expect(button(page, '查看实验')).toHaveCount(0)
  await button(page, '筹备实验').click()
  await form.getByLabel('实验名称').fill('重做对照')
  await form.getByRole('textbox', { name: '参数', exact: true }).fill('研究者核对后的条件')
  await button(page, '保存记录').click()
  await button(page, '查看实验').click()
  const run = dialog(page, '运行记录')
  await expect(run).toContainText('重做对照')
  await expect(run).toContainText('研究者核对后的条件')
  await expect(run.getByRole('button', { name: '用于文稿' })).toHaveCount(0)
  await run.getByRole('button', { name: '关闭', exact: true }).click()
  await page.locator('#left .nav').filter({ hasText: '实验' }).first().click()
  await expect(page.locator('.exp-link').filter({ hasText: '重做对照' })).toHaveCount(1)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await page.locator('.exp-link').filter({ hasText: '重做对照' }).click()
  await button(page, '查看复现提纲 · 第 8 页').click()
  await expect(comparison.getByLabel('对应页', { exact: true })).toHaveValue('8')
  await expect(comparison.getByLabel('查看来源页')).toHaveValue('8')
  await comparison.getByRole('button', { name: '关闭', exact: true }).click()
  await button(page, '后退').click()
  await expect(run).toContainText('重做对照')
  await run.locator('.cite').first().click()
  await expect(page.getByLabel('页码', { exact: true })).toHaveValue('8')
  await button(page, '后退').click()
  await expect(run).toContainText('重做对照')
  await button(page, '查看复现提纲 · 第 8 页').click()
  const remove = dialog(page, '删除研读记录？')
  await button(page, '删除研读记录').click()
  await expect(remove).toContainText('1 条实验记录会保留')
  await remove.getByRole('button', { name: '取消' }).click()
  await expect(comparison.getByLabel('查看来源页')).toHaveValue('8')
  await button(page, '删除研读记录').click()
  await button(page, '确认删除').click()
  await button(page, '后退').click()
  await expect(run).toContainText('复现提纲已移除')
  await expect(run).toContainText('研究者核对后的条件')
  await expect(button(page, '查看复现提纲 · 第 8 页')).toHaveCount(0)
})
