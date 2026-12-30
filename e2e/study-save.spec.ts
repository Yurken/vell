import { expect, test, type Page, type Locator } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { resolve } from 'node:path'
import { mockPaperReads, project } from './assistantFixture'

test.use({ headless: true })

type Request = {
  workspace?: { study: { paper: number; start: number; count: number } }
  taskId: string
  prompt: string
  history: unknown[]
  page?: unknown
  locationCount?: number
}
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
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
          const outline = request.prompt.includes('实验复现提纲') || request.prompt.startsWith('精读')
          emit({ type: 'started' })
          const reads =
            mode === 'partial'
              ? { ...request, workspace: { study: { ...request.workspace!.study, count: 1 } } }
              : request
          const pages = await window.paperReads.run(reads, emit)
          sessionStorage.setItem('study-reads', JSON.stringify(pages.map((p) => p.text)))
          if (request.prompt.includes('只输出一个 JSON 对象')) {
            const guide = request.prompt.split('\n').find((l) => l.startsWith('{"title"'))!
            emit({ type: 'delta', text: guide })
            emit({ type: 'done' })
            callback({ index, end: true })
            return
          }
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

async function prepare(page: Page, task = '翻译') {
  await button(page, '研读文献').click()
  const scope = dialog(page, '研读文献')
  await expect(scope.getByLabel('起始页')).toHaveCount(0)
  await expect(scope.locator('details')).toHaveCount(0)
  await button(page, '范围与语言').click()
  await scope.getByLabel('研读范围').selectOption('range')
  await scope.getByLabel('起始页').fill('7')
  await scope.getByLabel('页数').selectOption('2')
  await scope.getByLabel('目标语言').selectOption('英语')
  await button(page, task).click()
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

test('选择任务后自主打开文件，研读与草稿、上次任务隔离，结果逐页保存', async ({ page }) => {
  await mock(page)
  await page.locator('#question').fill('上轮私密问题')
  await button(page, '执行任务').click()
  await expect(page.locator('.exchange')).toContainText('私人备注')
  await prepare(page)
  await expect(dialog(page, '研读对照')).toBeVisible()
  const requests = await calls(page)
  expect(requests).toHaveLength(2)
  const job = requests[1]
  expect(job).toMatchObject({
    workspace: { study: { paper: 1, start: 7, count: 2 } },
    history: [],
    readOnly: true,
    tools: true,
  })
  expect(job.prompt).toContain('翻译为英语')
  for (const key of ['locationCount', 'page', 'images', 'actionTools', 'mcpEnabled', 'corpus', 'visualTools'])
    expect(job).not.toHaveProperty(key)
  const reads = await page.evaluate(() => JSON.parse(sessionStorage.getItem('study-reads')!) as string[])
  expect(reads).toHaveLength(2)
  for (const raw of reads) {
    expect(raw.length).toBeGreaterThan(30)
    expect(job.prompt).not.toContain(raw.slice(0, 30))
  }
  expect(JSON.stringify(job)).not.toMatch(/上轮私密问题|私人备注|vell-research-plan|read_location/)
  const comparison = dialog(page, '研读对照')
  await expect(comparison).toContainText('翻译 · 英语 · 第 7–8 页')
  await expect(comparison.locator('.rd-study-body')).toHaveText('译文七')
  await comparison.getByLabel('查看来源页').selectOption('8')
  await expect(comparison.locator('.rd-study-body')).toHaveText('译文八')
  await comparison.getByRole('button', { name: '关闭', exact: true }).click()
  await button(page, '任务记录').click()
  await button(page, '清空项目任务记录').click()
  await button(page, '确认删除').click()
  await expect(dialog(page, '任务记录')).toContainText('暂无任务记录')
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

test('精读默认全文，无需填写页码或再次发送，进度来自文件工具回执', async ({ page }) => {
  await mock(page)
  await button(page, '研读文献').click()
  await button(page, '精读').press('Enter')
  await expect(dialog(page, '研读对照')).toContainText('第 1–9 页')
  expect((await calls(page))[0].workspace).toEqual({ study: { paper: 1, start: 1, count: 9 } })
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('study-reads')!).length)).toBe(9)
  await page.keyboard.press('Escape')
  await expect(page.locator('#question')).toHaveValue('')
  await expect(button(page, '打开研读')).toBeVisible()
})

test('模型仅读取第一页时，返回两页译文也不能保留为研读', async ({ page }) => {
  await mock(page, 'partial')
  await prepare(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('未读完')
  await mock(page)
  await button(page, '重新研读').click()
  await expect(dialog(page, '研读对照')).toContainText('译文七')
  await page.keyboard.press('Escape')
  await button(page, '研读文献').click()
  await expect(button(page, '已保留 · 1')).toBeVisible()
})

test('中断和停止的部分译文不能保留，后台运行时可返回原任务', async ({ page }) => {
  await mock(page, 'error')
  await prepare(page)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('合成中断')
  await mock(page, 'wait')
  await button(page, '重新研读').click()
  await expect(page.getByLabel('研读进度')).toHaveAttribute('value', '2')
  await button(page, '后台运行').click()
  await button(page, '研读文献').click()
  await button(page, '停止研读').click()
  await expect(page.locator('.exchange').last()).toContainText('任务已停止')
  await button(page, '研读文献').click()
  await expect(dialog(page, '研读文献')).not.toContainText('已保留')
  expect(await calls(page)).toHaveLength(2)
})

test('移除原文后仍可恢复同一文献并跨模块打开成果', async ({ page }) => {
  await mock(page)
  await prepare(page)
  await expect(dialog(page, '研读对照')).toBeVisible()
  await page.keyboard.press('Escape')
  const library = page.locator('#left .nav').filter({ hasText: '文献库' }).first()
  await library.click()
  await button(page, '编辑文献信息').click()
  await button(page, '从项目移除').click()
  await button(page, '确认移除').click()
  await expect(button(page, '打开研读')).toHaveCount(0)
  expect(await calls(page)).toHaveLength(1)
  await button(page, '恢复已移除的文献').click()
  await button(page, '恢复并定位').click()
  await expect(page.locator('.rd-pagenum')).toHaveValue('7')
  await library.click()
  await button(page, '打开研读').click()
  await expect(dialog(page, '研读对照').locator('.rd-study-body')).toHaveText('译文七')
})

test('复现提纲指定页后筹备实验，取消无副作用，往返恢复对应页，计划中不作为结果', async ({ page }) => {
  await mock(page)
  await prepare(page, '复现提纲')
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

test('架构图解只授权本页，读取图注后直接打开保存的图解', async ({ page }) => {
  await mock(page)
  await button(page, '研读文献').click()
  await button(page, '架构图解').click()
  await expect(button(page, '图解已保存')).toBeVisible()
  const [job] = await calls(page)
  expect(job.workspace).toEqual({ study: { paper: 1, start: 1, count: 1 } })
  expect(job).not.toHaveProperty('images')
  expect((await project(page)).papers[0].studies?.[0]).toMatchObject({
    task: '架构图解',
    figure: { origin: 'page' },
  })
})

test('亮暗窄窗可用键盘直接研读，范围选项不溢出', async ({ page }, info) => {
  await mock(page)
  const view = dialog(page, '研读文献')
  for (const [theme, label] of [
    ['light', '亮色'],
    ['dark', '暗色'],
  ]) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await button(page, label).click()
    await page.setViewportSize({ width: 880, height: 630 })
    await button(page, '研读文献').press('Enter')
    await expect(button(view, '精读')).toBeFocused()
    await view.screenshot({ path: info.outputPath('study-' + theme + '.png') })
    await button(view, '范围与语言').press('Space')
    await view.getByLabel('研读范围').selectOption('range')
    await view.getByLabel('起始页').fill('0')
    await expect(button(view, '精读')).toBeDisabled()
    await view.getByLabel('起始页').fill('1')
    expect(await view.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
    await page.keyboard.press('Escape')
  }
  expect(await calls(page)).toHaveLength(0)
})
