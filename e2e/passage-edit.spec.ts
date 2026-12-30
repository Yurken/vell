import { mockPaperReads } from './assistantFixture'
import { expect, test, type Page, type Locator } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const body = (page: Page) => page.getByLabel('段落正文')
const requests = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('passage-requests') ?? '[]') as { prompt: string }[])
async function highlight(area: Locator, offset: number, length: number) {
  await area.selectText()
  await area.press('ArrowLeft')
  for (let i = 0; i < offset; i++) await area.press('ArrowRight')
  for (let i = 0; i < length; i++) await area.press('Shift+ArrowRight')
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('writing-test')
  await button(page, '保存设置').click()
  await mockPaperReads(page)
  await page.evaluate(() => {
    let id = 0
    const listeners = new Map<number, (event: unknown) => void>()
    const calls: unknown[] = []
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (event: unknown) => void) {
          listeners.set(++id, fn)
          return id
        },
        unregisterCallback(key: number) {
          listeners.delete(key)
        },
        async invoke(
          name: string,
          args: { request: { prompt: string; taskId: string }; onEvent: { id: number } },
        ) {
          if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
          if (name !== 'start_assistant') throw Error(name)
          const { request, onEvent } = args
          calls.push(request)
          sessionStorage.setItem('passage-requests', JSON.stringify(calls))
          const emit = listeners.get(onEvent.id)!
          let index = 0
          const send = (event: object) => emit({ index: index++, message: { ...request, ...event } })
          send({ type: 'started' })
          const records = await window.paperReads.run(request, send)
          sessionStorage.setItem('passage-reads', JSON.stringify(records.map((m) => m.text)))
          send({ type: 'delta', text: '回复正文示例' })
          if (request.prompt.includes('润色'))
            send({ type: 'proposal', proposalId: request.taskId, text: '建议改文' })
          send({ type: 'done' })
          emit({ index, end: true })
        },
      },
    })
  })
})

test('润色只发送选区和确认的上下文，提案可修改和撤销，重启后仍可恢复', async ({ page }) => {
  await page.getByText('开始写作').click()
  const field = body(page)
  await field.fill('前言原句尾段')
  await highlight(field, 2, 2)
  await button(page, '处理选区').click()
  await expect(page.getByRole('dialog').locator('.quote')).toHaveText('原句')
  await page.getByLabel('选区前').check()
  await button(page, '润色').click()
  await button(page, '查看修改').click()
  const [first] = await requests(page)
  expect(first.prompt).not.toMatch(/前言|原句/)
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('passage-reads')!))).toEqual([
    '原句',
    '前言',
  ])
  expect(JSON.stringify(first)).not.toMatch(/尾段|baseline|blockId|draftId/)
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('del')).toHaveText('原句')
  await expect(dialog.locator('ins')).toHaveText('建议改文')
  await dialog.getByLabel('待写入文字').fill('改后文字')
  await expect(field).toHaveValue('前言原句尾段')
  await button(page, '确认替换').click()
  await expect(field).toHaveValue('前言改后文字尾段')
  await expect(page.getByText('已采纳')).toBeVisible()
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await button(page, '撤销修改').click()
  await expect(field).toHaveValue('前言原句尾段')
  await expect(button(page, '查看修改')).toBeVisible()
  await expect(button(page, '预览插入')).toBeVisible()
})

test('翻译请求锁定原稿位置，正文变化后禁止覆盖，重试不重复授权原选区', async ({ page }) => {
  await page.getByText('开始写作').click()
  const field = body(page)
  await field.fill('翻译目标段落')
  await field.selectText()
  await button(page, '写作工具').click()
  await button(page, '翻译').click()
  await field.fill('作者刚修改的段落')
  await expect(field).toHaveValue('作者刚修改的段落')
  await expect(page.locator('#question')).not.toHaveValue(/作者刚修改/)
  await button(page, '查看修改').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('alert')).toContainText('段落已修改')
  await expect(dialog).toContainText('作者刚修改的段落')
  await expect(button(page, '确认替换')).toBeDisabled()
  await button(page, '插在选区后').click()
  await expect(button(page, '确认插入')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(field).toHaveValue('作者刚修改的段落')
  await button(page, '用作任务说明').click()
  await expect(page.locator('.assistant-files')).toHaveCount(0)
  await button(page, '执行任务').click()
  await expect(page.locator('.exchange')).toHaveCount(2)
  await expect(button(page, '查看修改')).toHaveCount(1)
  expect((await requests(page))[1].prompt).not.toContain('翻译目标段落')
})

test('续写从选区结束处插入，切换稿件后仍在原稿就位，删除会话不影响独立撤销', async ({ page }) => {
  await page.getByText('开始写作').click()
  await body(page).fill('甲乙丙丁')
  await highlight(body(page), 1, 2)
  await button(page, '处理选区').click()
  await button(page, '续写').click()
  await button(page, '文稿').click()
  await button(page, '新建文稿').click()
  await body(page).fill('另一个稿件')
  await button(page, '查看修改').click()
  await expect(button(page, '插在选区后')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('dialog')).toContainText('未命名文稿')
  await button(page, '确认插入').click()
  await expect(body(page)).toHaveValue('甲乙丙回复正文示例丁')
  await button(page, '任务记录').click()
  await button(page, '清空项目任务记录').click()
  await button(page, '确认删除').click()
  await page.keyboard.press('Escape')
  await button(page, '撤销修改').click()
  await expect(body(page)).toHaveValue('甲乙丙丁')
  await button(page, '文稿').click()
  await button(page, '新文稿 2').click()
  await expect(body(page)).toHaveValue('另一个稿件')
})
