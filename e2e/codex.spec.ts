import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import type { Corpus } from '../src/features/assistant/corpus'
import { button, mockPaperReads, project, question, send } from './assistantFixture'

type Request = {
  provider: string
  apiKey: string
  model: string
  baseUrl: string
  offline: boolean
  taskId: string
  projectId: string
  sessionId: string
  prompt: string
  image?: string
  history?: unknown[]
  corpus?: Corpus
  locationCount?: number
}
const local = 'http://127.0.0.1:11434/v1'
const secret = 'fixture-api-only'
const cli = { provider: 'codex', baseUrl: 'codex://cli', offline: false, apiKey: '' }
const provider = (page: Page) => page.getByLabel('接口', { exact: true })
const model = (page: Page) => page.getByLabel('模型', { exact: true })
const key = (page: Page) => page.getByLabel('API 密钥', { exact: true })
const offline = (page: Page) => page.getByLabel('仅连接本机模型')
const settings = (page: Page) => page.getByRole('dialog', { name: '模型设置' })
const save = (page: Page) => button(page, '保存设置')
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('codex-requests') ?? '[]') as Request[])

// Install the desktop bridge after browser storage initialization. Only synthetic
// replies are used, and no CLI process or connection to a model is required.
async function mock(page: Page) {
  await mockPaperReads(page)
  await page.evaluate(
    (raw) => {
      const callbacks = new Map<number, (payload: unknown) => void>()
      let id = 0
      const sent: Request[] = []
      Object.assign(window, {
        isTauri: true,
        __TAURI_INTERNALS__: {
          transformCallback(fn: (payload: unknown) => void) {
            callbacks.set(++id, fn)
            return id
          },
          unregisterCallback(n: number) {
            callbacks.delete(n)
          },
          async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
            if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
            if (name === 'codex_status') {
              sessionStorage.setItem('codex-checked', 'yes')
              const loggedIn = !sessionStorage.getItem('signed-out')
              return {
                installed: true,
                loggedIn,
                authMode: loggedIn ? 'chatgpt' : undefined,
                models: ['demo-codex'],
                defaultModel: 'demo-codex',
              }
            }
            if (name !== 'start_assistant' && name !== 'start_figure_guide') throw Error(name)
            const { request } = args
            const { taskId, projectId, sessionId, corpus, image } = request
            const imageMatches = image === document.querySelector<HTMLImageElement>('.fg-preview img')?.src
            sent.push({
              ...request,
              image: image ? (imageMatches ? 'preview' : 'unexpected') : undefined,
              apiKey: request.apiKey ? 'present' : request.apiKey,
            })
            sessionStorage.setItem('codex-requests', JSON.stringify(sent))
            if (name === 'start_figure_guide') {
              const guide = JSON.parse(raw)
              for (const node of guide.nodes)
                node.evidence = [{ kind: 'figure', locator: '图中', claim: '图中所示变换' }]
              return JSON.stringify(guide)
            }
            const channel = callbacks.get(args.onEvent.id)!
            let index = 0
            const emit = (event: object) =>
              channel({ index: index++, message: { taskId, projectId, sessionId, ...event } })
            emit({ type: 'started' })
            const reads = await window.paperReads.run(request, emit)
            sessionStorage.setItem('codex-reads', JSON.stringify(reads))
            if (corpus?.runs.length) {
              emit({ type: 'tool', name: 'inspect_selected_runs' })
              emit({ type: 'proposal', proposalId: taskId, text: '实验建议草稿' })
            }
            emit({ type: 'delta', text: '模拟回复 ' })
            emit({ type: 'delta', text: String(sent.length) })
            emit({ type: 'usage', usage: { input: 31, output: 8, calls: 1 } })
            emit({ type: 'done' })
            channel({ index, end: true })
          },
        },
      })
    },
    readFileSync('src/features/reader/guide/sample.json', 'utf8'),
  )
}

async function choose(page: Page) {
  await openModelSettings(page)
  await provider(page).selectOption('codex')
  await offline(page).uncheck()
  await expect(settings(page)).toContainText('已通过 ChatGPT 登录')
  await expect(model(page)).toHaveValue('default')
  await save(page).click()
  await expect(settings(page)).toHaveCount(0)
  await expect(page.locator('.composer .model option:checked')).toHaveText('Codex CLI')
}
async function answer(page: Page, n: number) {
  await expect(page.locator('.exchange').last().getByText('模拟回复 ' + n, { exact: true })).toBeVisible()
  await expect(button(page, '停止')).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#right')).toBeVisible()
})

test('仅本机时不探测，未登录不能保存，登录后可选择 Codex 模型', async ({ page }) => {
  await mock(page)
  await page.evaluate(() => sessionStorage.setItem('signed-out', 'yes'))
  await openModelSettings(page)
  await provider(page).selectOption('codex')
  await expect(offline(page)).toBeChecked()
  await expect(save(page)).toBeDisabled()
  expect(await page.evaluate(() => sessionStorage.getItem('codex-checked'))).toBeNull()
  await offline(page).uncheck()
  await expect(settings(page)).toContainText('codex login')
  await expect(save(page)).toBeDisabled()
  await page.evaluate(() => sessionStorage.removeItem('signed-out'))
  await button(page, '重新检测 Codex').click()
  await expect(settings(page)).toContainText('已通过 ChatGPT 登录')
  await model(page).selectOption('demo-codex')
  await save(page).click()
  await send(page, '第一轮')
  await answer(page, 1)
  await send(page, '第二轮')
  await answer(page, 2)
  const [a, b] = await calls(page)
  expect(a).toMatchObject({ ...cli, model: 'demo-codex', history: [] })
  expect(a).not.toHaveProperty('credentialToken')
  expect(b.history).toMatchObject([
    { role: 'user', content: '第一轮' },
    { role: 'assistant', content: '模拟回复 1' },
  ])
  expect((await project(page)).messages.at(-1)).toMatchObject({
    provider: 'codex',
    usage: { input: 31, output: 8, calls: 1 },
  })
})

test('本机、API 和 Codex 往返切换时沿用当前对话，密钥仍按连接隔离', async ({ page }) => {
  await mock(page)
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill(local)
  await model(page).fill('local-model')
  await key(page).fill(secret)
  await save(page).click()
  await send(page, '本地问题')
  await answer(page, 1)

  await choose(page)
  await send(page, '云端问题')
  await answer(page, 2)
  const [first, codex] = await calls(page)
  expect(first).toMatchObject({ baseUrl: local, apiKey: 'present', offline: true })
  const history = [
    { role: 'user', content: '本地问题' },
    { role: 'assistant', content: '模拟回复 1' },
  ]
  expect(codex).toMatchObject({ ...cli, model: 'default', sessionId: first.sessionId, history })
  expect(codex).not.toHaveProperty('credentialToken')

  await openModelSettings(page)
  await expect(key(page)).toHaveCount(0)
  await expect(page.getByLabel('服务地址')).toHaveCount(0)
  await provider(page).selectOption('responses')
  await expect(page.getByLabel('服务地址')).toHaveValue('')
  await expect(key(page)).toHaveValue('')
  await page.getByLabel('服务地址').fill('https://mock.invalid/v1')
  await model(page).fill('remote-model')
  await save(page).click()
  await send(page, 'API 问题')
  await answer(page, 3)
  history.push({ role: 'user', content: '云端问题' }, { role: 'assistant', content: '模拟回复 2' })
  expect((await calls(page))[2]).toMatchObject({
    provider: 'responses',
    model: 'remote-model',
    apiKey: '',
    sessionId: first.sessionId,
    history,
  })
  await project(page)
  await page.reload()
  await expect(page.locator('#right')).toBeVisible()
  await mock(page)
  await openModelSettings(page)
  const profiles = page.getByLabel('切换配置')
  for (const name of ['local-model', 'remote-model', 'Codex CLI']) await expect(profiles).toContainText(name)
  await button(page, '配置历史').click()
  await expect(settings(page)).not.toContainText('codex://')
  await button(page, '载入配置 local-model').click()
  await expect(offline(page)).toBeChecked()
  await expect(key(page)).toHaveValue('')
  await expect(page.getByLabel('服务地址')).toHaveValue(local)
  await save(page).click()
  await send(page, '恢复本机')
  await answer(page, 1)
  history.push({ role: 'user', content: 'API 问题' }, { role: 'assistant', content: '模拟回复 3' })
  expect((await calls(page))[0]).toMatchObject({
    provider: 'openai',
    model: 'local-model',
    offline: true,
    apiKey: '',
    sessionId: first.sessionId,
    history,
  })
})

test('Codex 研读和图解分别使用已确认的页面与选图，两者均不附带普通对话', async ({ page }) => {
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-page canvas').first()).toBeVisible()
  await mock(page)
  await choose(page)
  await send(page, '上一轮私密问题')
  await answer(page, 1)
  await button(page, '研读文献').click()
  const study = page.getByRole('dialog', { name: '研读文献' })
  await study.getByLabel('起始页').fill('7')
  await expect(study.locator('details > summary')).toContainText('第 7 页')
  const excerpt = await study.locator('details > div').textContent()
  await button(page, '交给 Vell').click()
  await button(page, '发送').click()
  const preview = page.getByRole('dialog', { name: '发送预览' })
  await expect(preview).toContainText('Codex CLI')
  await expect(preview).toContainText('不附带历史对话')
  expect(await calls(page)).toHaveLength(1)
  await button(page, '确认发送').click()
  await answer(page, 2)
  const read = (await calls(page))[1]
  expect(read).toMatchObject({ ...cli, history: [] })
  expect(read).not.toHaveProperty('page')
  expect(read).not.toHaveProperty('mcpEnabled')
  expect(read.locationCount).toBe(1)
  expect(read.corpus).toBeUndefined()
  expect(excerpt).toBeTruthy()
  expect(read.prompt).not.toContain(JSON.stringify(excerpt).slice(1, -1))
  expect(JSON.parse(read.prompt.split('\n').at(-1)!)).toEqual([
    { id: 'L1', title: expect.any(String), page: 7 },
  ])
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('codex-reads')!))).toMatchObject([
    { id: 'L1', page: 7, text: excerpt },
  ])
  await button(page, '保留研读').click()
  await button(page, '打开研读').click()
  await expect(page.locator('.rd-study-body')).toHaveText('模拟回复 2')
  const comparison = page.getByRole('dialog', { name: '研读对照' })
  await comparison.getByRole('button', { name: '架构图解' }).click()
  const diagram = page.getByRole('dialog', { name: '架构图解' })
  await expect(diagram).toContainText('Codex CLI')
  await button(page, '使用整页').click()
  await expect(page.getByAltText('选区预览')).toBeVisible()
  await expect(page.getByLabel('附带第 7 页正文')).not.toBeChecked()
  await button(page, '生成图解').click()
  await expect(page.getByAltText('论文原图')).toBeVisible()
  const image = (await calls(page))[2]
  expect(image).toMatchObject({ ...cli, image: 'preview' })
  for (const k of ['credentialToken', 'history', 'page', 'corpus', 'tools', 'mcpEnabled', 'locationCount'])
    expect(image).not.toHaveProperty(k)
  expect(image.prompt).toContain('未附正文')
  expect(image.prompt).not.toMatch(/上一轮私密问题|模拟回复/)
})

test('Codex 按需核对勾选的实验，保留出处并等待用户确认写作建议', async ({ page }) => {
  await mock(page)
  await choose(page)
  await page.locator('#left .nav').filter({ hasText: '实验' }).first().click()
  await button(page, '记录实验').click()
  const form = page.getByRole('dialog', { name: '记录实验' })
  await form.getByLabel('实验名称').fill('基线')
  await form.getByLabel('结果', { exact: true }).fill('准确率 = 77%')
  await form.getByLabel('运行日志').fill('仅本机的日志')
  await button(page, '保存记录').click()
  await button(page, '本次资料').click()
  await page.getByRole('checkbox', { name: '实验 · 基线', exact: true }).check()
  await button(page, '确认范围').click()
  await send(page, '核对结果并起草讨论')
  await page.getByLabel('仅按需读取勾选的文献页与实验').check()
  await button(page, '确认发送').click()
  await answer(page, 1)
  const [sent] = await calls(page)
  expect(sent).toMatchObject({ ...cli, tools: true, history: [], prompt: '核对结果并起草讨论' })
  expect(sent.corpus?.runs).toHaveLength(1)
  expect(sent.corpus?.runs[0].text).toContain('77%')
  expect(JSON.stringify(sent)).not.toContain('仅本机的日志')
  await expect(button(page, '预览插入')).toBeVisible()
  const result = (await project(page)).messages.at(-1)!
  expect(result.proposal?.status).toBe('pending')
  expect(result.runChoices).toHaveLength(1)
  await question(page).fill('普通后续问题')
  await button(page, '发送').click()
  await answer(page, 2)
  expect((await calls(page))[1]).not.toHaveProperty('corpus')
})
