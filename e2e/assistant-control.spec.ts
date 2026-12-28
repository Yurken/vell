import { expect, test, type Page } from '@playwright/test'
import { resolve } from 'node:path'
import type { Project, Workspace } from '../src/shared/model'

type Request = {
  sessionId: string
  prompt: string
  taskId: string
  history: { content: string }[]
  page?: unknown
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const question = (page: Page) => page.getByLabel('询问 Vell', { exact: true })
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('assistant-calls') ?? '[]') as Request[])
async function project(page: Page) {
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

async function setup(page: Page, remote = false) {
  await page.goto('/')
  await button(page, '模型设置').click()
  if (remote) await page.getByLabel('仅连接本机模型').uncheck()
  await page.getByLabel('服务地址').fill(remote ? 'https://mock.invalid/v1' : 'http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await button(page, '保存设置').click()
  await transport(page)
}

async function transport(page: Page) {
  await page.evaluate(() => {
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
  })
}
async function send(page: Page, text: string) {
  await question(page).fill(text)
  await question(page).press('Enter')
}
async function memories(page: Page) {
  await button(page, '本次资料').click()
  await button(page, '项目记忆').click()
}

test('项目记忆保存、编辑和撤销权限，取消发送保留草稿，答复不被历史转发', async ({ page }) => {
  await setup(page)
  await send(page, '起点')
  await button(page, '存为项目记忆').click()
  const text = page.getByLabel('记忆内容')
  await expect(text).toHaveValue('合成回复 1')
  await text.fill('私人备注')
  await button(page, '保存记忆').click()
  await project(page)
  await page.reload()
  await expect(question(page)).toBeVisible()
  await transport(page)
  await send(page, '复查')
  expect((await calls(page))[1].prompt).toBe('复查')
  await memories(page)
  const box = page.getByRole('checkbox', { name: '项目记忆 · 1' })
  await expect(box).not.toBeChecked()
  await button(page, '编辑 项目记忆 · 1').click()
  await text.fill('内部术语')
  await button(page, '保存记忆').click()
  await box.check()
  await button(page, '确认范围').click()
  await send(page, '解释')
  const preview = page.getByRole('dialog', { name: '发送预览' })
  await expect(preview).toContainText('内部术语')
  await preview.getByText('将附带的对话 · 2 轮').click()
  await expect(preview.getByText('合成回复 2')).toBeVisible()
  await button(page, '取消发送').click()
  expect(await calls(page)).toHaveLength(2)
  await expect(question(page)).toHaveValue('解释')
  await button(page, '发送').click()
  await button(page, '确认发送').click()
  await expect(page.getByText('合成回复 3')).toBeVisible()
  await send(page, '后续')
  const sent = await calls(page)
  expect(sent[2].prompt).toContain('内部术语')
  expect(JSON.stringify(sent[3])).not.toMatch(/合成回复 3|内部术语|私人备注/)
  await memories(page)
  await box.check()
  await button(page, '确认范围').click()
  await memories(page)
  await button(page, '删除 项目记忆 · 1').click()
  await button(page, '确认删除').click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.assistant-files')).toHaveCount(0)
  expect((await project(page)).assistantMemories).toEqual([])
})

test('本地文本与 PDF 逐页授权，移除页面并确认后仅发指定文字，不写入附件和引用', async ({ page }) => {
  await setup(page)
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  const input = page.getByLabel('选择本次文件')
  await input.setInputFiles({
    name: '记录.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('临时材料 unique-2026'),
  })
  await page.getByLabel('记录.md', { exact: true }).check()
  await input.setInputFiles(resolve('docs/vell-research-plan.pdf'))
  await page.getByLabel('资料页码').fill('6')
  await page.getByRole('checkbox', { name: /第 6 页/ }).check()
  await page.getByLabel('资料页码').fill('7')
  await page.getByRole('checkbox', { name: /第 7 页/ }).check()
  await button(page, '范围预览 · 3').click()
  await page.getByRole('button', { name: /移除 .*第 6 页/ }).click()
  await button(page, '确认范围').click()
  await send(page, '摘要')
  const preview = page.getByRole('dialog')
  await expect(preview).toContainText('按需询问时间范围或筛选标准')
  await expect(preview).not.toContainText('第 6 页')
  expect(await calls(page)).toEqual([])
  await button(page, '确认发送').click()
  const [first] = await calls(page)
  expect(first.prompt).toContain('unique-2026')
  expect(first.prompt).toContain('按需询问时间范围或筛选标准')
  expect(first.prompt).not.toMatch(/第 6 页|file:|%PDF/)
  expect(first.page).toBeUndefined()
  const saved = await project(page)
  expect(saved.papers).toEqual([])
  expect(JSON.stringify(saved)).not.toMatch(/unique-2026|按需询问时间范围或筛选标准/)
  expect(saved.messages[0].source).toBeUndefined()
  await button(page, '重试').click()
  await button(page, '发送').click()
  expect((await calls(page))[1]).toMatchObject({ prompt: '摘要', history: [] })
})

test('远端普通提问可直发，跨模块材料显示目标和完整范围，取消不外发', async ({ page }) => {
  await setup(page, true)
  await send(page, '人工输入')
  await expect(page.getByText('合成回复 1')).toBeVisible()
  await page.locator('.start-list').getByText('新建笔记').click()
  await page.getByLabel('笔记内容').fill('客观依据 ABC')
  await button(page, '询问 Vell').click()
  await button(page, '发送').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('https://mock.invalid/v1')
  await expect(dialog).toContainText('客观依据 ABC')
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveValue(/整理笔记/)
  expect(await calls(page)).toHaveLength(1)
  await button(page, '附带历史对话').click()
  await button(page, '发送预览').click()
  await expect(dialog).toContainText('不附带历史对话')
  await button(page, '确认发送').click()
  const [, next] = await calls(page)
  expect(next.prompt).toContain('客观依据 ABC')
  expect(next.history).toEqual([])
})

test('每轮取最后一次累计用量，未报告单列，按会话删除与清空均可取消并保留草稿', async ({ page }) => {
  await setup(page)
  await send(page, '用量基线')
  await expect(page.locator('.chat-usage')).toHaveText('输入 20 · 输出 3')
  await send(page, '未报告')
  await expect(page.locator('.chat-usage').last()).toHaveText('用量未报告')
  await button(page, '新对话').click()
  await send(page, '第二次会话')
  await question(page).fill('未发送的草稿')
  await project(page)
  await page.reload()
  await button(page, '对话记录').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.chat-usage')).toContainText('输入 40 · 输出 6 · 部分')
  await page.getByLabel('查找对话').fill('基线')
  await expect(dialog.locator('.chat-entry')).toHaveCount(1)
  await button(page, '删除对话 用量基线').click()
  await button(page, '取消').click()
  await button(page, '删除对话 用量基线').click()
  await button(page, '确认删除').click()
  await expect(dialog.locator('.chat-usage')).toContainText('输入 20 · 输出 3')
  await expect(dialog).not.toContainText('部分')
  await button(page, '清空项目对话').click()
  await page.keyboard.press('Escape')
  await expect(dialog).toContainText('第二次会话')
  await button(page, '清空项目对话').click()
  await button(page, '确认删除').click()
  await expect(dialog).toContainText('暂无对话')
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveValue('未发送的草稿')
  const saved = await project(page)
  expect(saved.messages).toEqual([])
  expect(saved.sessionId).not.toBe((await calls(page))[2].sessionId)
})

async function anchoredNote(page: Page) {
  await page.getByText(/打开示例文献/).click()
  const input = page.getByLabel('页码', { exact: true })
  await input.fill('7')
  await input.press('Enter')
  await page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' }).selectText()
  await page.locator('.rd-popup').getByText('摘录', { exact: true }).click()
  await button(page, '打开笔记').click()
  await page.getByLabel('笔记内容').fill('仅发送这段修改后的笔记')
  await button(page, '询问 Vell').click()
}

const side = (page: Page) => page.locator('#right')
const vell = (page: Page) => side(page).getByRole('button', { name: 'Vell', exact: true }).click()

test('带出处的笔记转助手，原句留在本机，回答写稿与存笔记保留锚点，删除会话不影响已用材料', async ({
  page,
}) => {
  await setup(page)
  await anchoredNote(page)
  await button(page, '发送').click()
  const quote = '按需询问时间范围或筛选标准'
  const first = (await calls(page))[0]
  expect(first.prompt).toContain('仅发送这段修改后的笔记')
  expect(JSON.stringify(first)).not.toContain(quote)
  await expect(side(page).locator('.cite')).toContainText('第 7 页')
  await side(page).getByText('查看原句').click()
  await expect(side(page)).toContainText(quote)
  await side(page).getByRole('button', { name: '存为笔记', exact: true }).click()
  await vell(page)
  await side(page).getByRole('button', { name: '用于文稿', exact: true }).click()
  await button(page, '插入段落与引用').click()
  await vell(page)
  await button(page, '重试').click()
  await button(page, '发送').click()
  await expect(side(page).locator('.exchange').last().locator('.cite')).toHaveCount(0)
  await button(page, '对话记录').click()
  await button(page, '清空项目对话').click()
  await button(page, '确认删除').click()
  const saved = await project(page)
  const source = saved.notes.find((note) => note.text === '合成回复 1')?.source
  expect(source?.quote).toContain(quote)
  expect(source?.page).toBe(7)
  expect(saved.drafts[0].blocks.find((b) => b.text === '合成回复 1')?.source).toEqual(source)
  expect(saved.messages).toEqual([])
})

test('含无出处或多个出处时不推断引用，历史记录可选用原句、页码或不附引用', async ({ page }) => {
  await setup(page)
  await anchoredNote(page)
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  await page
    .getByLabel('选择本次文件')
    .setInputFiles({ name: '额外资料.txt', mimeType: 'text/plain', buffer: Buffer.from('辅助文本') })
  await page.getByLabel('额外资料.txt', { exact: true }).check()
  await button(page, '确认范围').click()
  await button(page, '发送').click()
  await button(page, '确认发送').click()
  await expect(side(page).getByText('可选出处 · 1')).toBeVisible()
  await button(page, '存为笔记').click()
  const chooser = page.getByRole('dialog', { name: '选择出处' })
  await expect(chooser.getByLabel('不附引用')).toBeChecked()
  await expect(chooser).toContainText('按需询问时间范围或筛选标准')
  await button(page, '确认选择').click()
  const first = await project(page)
  expect(first.notes.find((note) => note.text === '合成回复 1')?.source).toBeUndefined()
  await vell(page)
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  await page.getByLabel('从项目选择 PDF').selectOption({ index: 1 })
  const number = page.getByLabel('资料页码')
  await number.fill('6')
  await page.getByRole('checkbox', { name: /第 6 页/ }).check()
  await number.fill('7')
  await page.getByRole('checkbox', { name: /第 7 页/ }).check()
  await button(page, '确认范围').click()
  await send(page, '多页材料')
  await button(page, '确认发送').click()
  await expect(side(page).getByText('可选出处 · 2')).toBeVisible()
  await button(page, '新对话').click()
  await project(page)
  await page.reload()
  await button(page, '对话记录').click()
  await page.getByRole('dialog').locator('.chat-entry .list-row').click()
  const entry = side(page).locator('.exchange').last()
  await entry.getByRole('button', { name: '预览插入' }).click()
  await chooser.getByRole('radio', { name: /第 6 页/ }).check()
  await button(page, '确认选择').click()
  await button(page, '插入段落与引用').click()
  const saved = await project(page)
  expect(saved.messages.every((m) => !m.source)).toBe(true)
  expect(saved.drafts[0].blocks.find((b) => b.text === '合成建议')?.source?.page).toBe(6)
})

test('连续使用技能只在本对话生效，变量不沿用，填入与预览均不实际调用模型', async ({ page }) => {
  await setup(page)
  const field = question(page)
  await field.press('/')
  await button(page, '比较研究方法').click()
  const value = page.getByLabel('比较维度', { exact: true })
  await value.fill('样本量')
  await page.getByLabel('在本次对话中连续使用').check()
  await button(page, '填入问题').click()
  expect(await calls(page)).toHaveLength(0)
  await button(page, '发送').click()
  await expect(page.getByText('合成回复 1')).toBeVisible()
  await send(page, '后续问题')
  await expect(value).toHaveValue('')
  await expect(button(page, '填入问题')).toBeDisabled()
  expect(await calls(page)).toHaveLength(1)
  await value.fill('验证集')
  await button(page, '填入问题').click()
  await expect(field).toHaveValue(/后续问题[\s\S]+验证集/)
  await expect(field).not.toHaveValue(/样本量/)
  await button(page, '发送预览').click()
  await button(page, '取消发送').click()
  expect(await calls(page)).toHaveLength(1)
  await button(page, '新对话').click()
  await expect(button(page, '停止连续使用')).toHaveCount(0)
  await expect(field).toHaveValue(/后续问题/)
})

test('网页与 PDF 混合问答只发送明示的笔记正文，写作前从两个锚点中选择', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  await expect(page.locator('.rd-text span').first()).toBeVisible()
  await page.keyboard.press('Alt+Shift+v')
  await button(page, '网页摘录').click()
  await page.getByLabel('来源网址').fill('https://journal.example/internal')
  await page.getByLabel('页面标题').fill('原网页标题')
  await page.getByLabel('网页正文').fill('原网页片段不发给模型')
  await button(page, '存为笔记').click()
  await page.getByLabel('笔记内容').fill('选中网页笔记')

  await page.locator('.nt-editor').getByRole('button', { name: '询问 Vell' }).click()
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  await page.getByLabel('从项目选择 PDF').selectOption({ index: 1 })
  await page.getByRole('checkbox', { name: /第 1 页/ }).check()
  await button(page, '确认范围').click()
  await button(page, '发送').click()
  await button(page, '确认发送').click()
  await expect(side(page).getByText('可选出处 · 2')).toBeVisible()
  const raw = JSON.stringify(await calls(page))
  expect(raw).toContain('选中网页笔记')
  expect(raw).not.toMatch(/journal.example|原网页片段|原网页标题/)
  await side(page).getByRole('button', { name: '用于文稿', exact: true }).click()
  const modal = page.getByRole('dialog', { name: '选择出处' })
  await expect(modal.getByLabel('不附引用')).toBeChecked()
  await modal.getByRole('radio', { name: /原网页标题/ }).check()
  await button(page, '确认选择').click()
  await button(page, '插入段落与引用').click()
  const saved = await project(page)
  expect(saved.drafts[0].blocks[0].web?.title).toBe('原网页标题')
  expect(saved.drafts[0].blocks[0].source).toBeUndefined()
})
