import { mockPaperReads, type PaperRequest } from './assistantFixture'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'

const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const reply = (p: Page) => p.getByRole('textbox', { name: '回复草稿', exact: true })
const panel = (p: Page) => p.getByRole('dialog', { name: '核对审稿回复' })
const go = (p: Page, name: string) => p.locator('#left .nav').filter({ hasText: name }).first().click()

// Pause the transport so the researcher can continue editing another response.
async function pauseModel(p: Page) {
  await mockPaperReads(p)
  await p.evaluate(() => {
    const callbacks = new Map<number, (value: unknown) => void>()
    let id = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(cb: (value: unknown) => void) {
          callbacks.set(++id, cb)
          return id
        },
        unregisterCallback(n: number) {
          callbacks.delete(n)
        },
        async invoke(name: string, args: { request: Record<string, unknown>; onEvent: { id: number } }) {
          if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
          if (name !== 'start_assistant') throw Error(name)
          const { request, onEvent } = args
          const send = callbacks.get(onEvent.id)!
          sessionStorage.setItem('last-reply', JSON.stringify(request))
          send({ index: 0, message: { ...request, type: 'started' } })
          let index = 1
          const material = await window.paperReads.run(request as PaperRequest, (event) =>
            send({ index: index++, message: { ...request, ...event } }),
          )
          sessionStorage.setItem('reply-materials', JSON.stringify(material))
          await new Promise<void>((resolve) =>
            window.addEventListener('finish-reply', () => resolve(), { once: true }),
          )
          send({ index: index++, message: { ...request, type: 'delta', text: '我方已补充抽样依据。' } })
          send({ index: index++, message: { ...request, type: 'done' } })
          send({ index, end: true })
        },
      },
    })
  })
}

async function freeze(p: Page) {
  await button(p, '保存送审稿').click()
  await button(p.getByRole('dialog', { name: '送审稿' }), '关闭').click()
}
async function setup(p: Page) {
  await p.goto('/')
  await p.getByText('开始写作').click()
  await p.getByLabel('段落正文').fill('第一轮送审原文。')
  await openModelSettings(p)
  const form = p.getByRole('dialog')
  await form.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await form.getByLabel('模型', { exact: true }).fill('review')
  await button(form, '保存设置').click()
  await go(p, '投稿')
  await button(p, '新建投稿').click()
  await p.getByLabel('期刊或会议').fill('方法学刊')
  await button(p, '保存投稿').click()
  await freeze(p)
  for (const [text, answer] of [
    ['请解释样本选择。', '手写初稿'],
    ['请说明参数。', '保留第二条'],
  ]) {
    await button(p, '添加意见').click()
    await p.getByLabel('审稿意见原文').fill(text)
    await button(p, '保存意见').click()
    await reply(p).fill(answer)
  }
  await p.getByLabel('选择意见').selectOption({ index: 0 })
  await p.getByLabel('关联段落').selectOption({ index: 1 })
  await pauseModel(p)
  await button(p, '起草回复').click()
  await expect
    .poll(() => p.evaluate(() => sessionStorage.getItem('reply-materials')))
    .toContain('请解释样本选择。')
  const actual = await p.evaluate(() => JSON.parse(sessionStorage.getItem('reply-materials')!))
  expect(actual.map((m: { text: string }) => m.text)).toEqual(['请解释样本选择。', '第一轮送审原文。'])
  const sent = await p.evaluate(() => sessionStorage.getItem('last-reply'))
  expect(sent).not.toMatch(/第一轮送审原文|请解释样本选择/)
  expect(sent).not.toMatch(
    /手写初稿|第二条|请说明参数|commentId|submissionId|replyOrigin|baseline|replyTarget/,
  )
}
async function finish(p: Page) {
  await p.evaluate(() => window.dispatchEvent(new Event('finish-reply')))
  await expect(button(p, '用于审稿回复')).toBeVisible()
}

test('回复完成时已切换意见，取消不改稿；基线变化后须重新核对，然后精确返回原意见', async ({ page: p }) => {
  await setup(p)
  const search = p.getByLabel('搜索审稿意见')
  await search.fill('参数')
  await expect(reply(p)).toHaveValue('保留第二条')
  await finish(p)
  await expect(button(p, '选用对话回复')).toHaveCount(0)
  await button(p, '用于审稿回复').click()
  await expect(panel(p)).toContainText('第 1 轮 · 意见 1')
  await expect(panel(p)).toContainText('手写初稿')
  await expect(button(panel(p), '追加到回复')).toBeEnabled()
  await p.keyboard.press('Escape')
  await expect(search).toHaveValue('参数')
  await expect(reply(p)).toHaveValue('保留第二条')
  await search.fill('样本')
  await expect(reply(p)).toHaveValue('手写初稿')
  await reply(p).fill('手写修订稿')
  await button(p, '选用对话回复').click()
  await expect(button(p, '追加到回复')).toBeDisabled()
  await p.keyboard.press('Escape')
  await search.fill('参数')
  await go(p, '写作')
  await p.getByLabel('段落正文').fill('手工修订后的样本条件。')
  await go(p, '笔记')
  await button(p, '用于审稿回复').click()
  await expect(panel(p)).toContainText('手工修订后的样本条件。')
  await expect(panel(p)).toContainText('手写修订稿')
  const apply = button(panel(p), '追加到回复')
  await expect(apply).toBeDisabled()
  await panel(p).getByLabel('已核对当前意见和材料').check()
  await panel(p).getByLabel('拟追加内容').fill('补充抽样依据。')
  await apply.click()
  await expect(reply(p)).toHaveValue('手写修订稿\n\n补充抽样依据。')
  await expect(reply(p)).toBeFocused()
  await expect(button(p, '标记已处理')).toBeEnabled()
  await expect(button(p, '用于审稿回复')).toHaveCount(0)
  await p.getByLabel('选择意见').selectOption({ index: 1 })
  await expect(reply(p)).toHaveValue('保留第二条')
  await expect(p.locator('.save-state')).toHaveText('已保存到本机')
  await p.reload()
  await button(p, '已追加 · 第 1 轮 · 意见 1').click()
  await expect(reply(p)).toHaveValue('手写修订稿\n\n补充抽样依据。')
  await expect(reply(p)).toBeFocused()
})

test('将未回复意见复制到下一轮并保存新稿，仍对照初审原文，原回答只返回只读旧轮', async ({ page: p }) => {
  await setup(p)
  await finish(p)
  await button(p, '新建返修轮次').click()
  await p.getByLabel(/复制 2 条待回复意见/).check()
  await button(p, '开始下一轮').click()
  await expect(button(p, '选用对话回复')).toHaveCount(0)
  await expect(button(p, '用于审稿回复')).toHaveCount(0)
  await go(p, '写作')
  await p.getByLabel('段落正文').fill('第二轮提交的修订稿。')
  await go(p, '投稿')
  await freeze(p)
  await p.getByText('对照送审稿', { exact: true }).click()
  await expect(p.locator('.sub-compare')).toContainText('第一轮送审原文。')
  await expect(p.locator('.sub-compare')).toContainText('第二轮提交的修订稿。')
  await button(p, '已归档 · 第 1 轮 · 意见 1').click()
  await expect(reply(p)).toHaveValue('手写初稿')
  await expect(reply(p)).not.toBeEditable()
  await expect(p.getByLabel('选择投稿').locator('option:checked')).toContainText('第 1 轮')
})
