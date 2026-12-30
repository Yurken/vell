import { expect, test, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'
import { fillNote } from './noteEditor'
import { mockPaperReads } from './assistantFixture'

async function configure(page: Page, model: string) {
  await openModelSettings(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await dialog.getByLabel('模型', { exact: true }).fill(model)
  await dialog.getByRole('button', { name: '保存设置' }).click()
}

// Keep browser storage and real Tauri Channel ordering. Only the assistant transport is simulated.
async function installTransport(page: Page) {
  await mockPaperReads(page)
  await page.evaluate(() => {
    type Request = {
      taskId: string
      sessionId: string
      projectId: string
      history: unknown[]
      prompt: string
      locationCount?: number
    }
    const calls: Request[] = []
    const hooks = new Map<number, (x: unknown) => void>()
    let seq = 0
    let cancel: () => void = () => {}
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(callback: (raw: unknown) => void) {
          hooks.set(++seq, callback)
          return seq
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name === 'assistant_workspace_reply') return window.paperReads.reply(args)
          if (name === 'stop_assistant') {
            cancel()
            return
          }
          if (name !== 'start_assistant') throw Error(name)
          const request = args.request
          calls.push(request)
          sessionStorage.setItem('test-calls', JSON.stringify(calls))
          const cb = hooks.get(args.onEvent.id)!
          const emit = (index: number, event: object) => cb({ index, message: { ...request, ...event } })
          emit(0, { type: 'started' })
          if (request.prompt === '暂停')
            return new Promise<void>((resolve) => {
              cancel = () => {
                emit(1, { type: 'cancelled' })
                resolve()
              }
            })
          let index = 1
          const question = request.prompt.split('\n')[0]
          if (question === '读取') await window.paperReads.run(request, (event) => emit(index++, event))
          else emit(index++, { type: 'delta', text: '模型回复' })
          emit(index + 1, { type: 'done' })
          cb({ index: index + 2, end: true })
          setTimeout(
            () => emit(index, { type: 'proposal', proposalId: request.taskId, text: '建议段落' + question }),
            80,
          )
        },
      },
    })
  })
}
async function send(page: Page, prompt: string) {
  const field = page.getByLabel('询问 Vell', { exact: true })
  await field.fill(prompt)
  await field.press('Enter')
}
test('流式提案晚于命令返回，拒绝不写入，改动后需复核，采纳可撤销', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('原文')
  await configure(page, 'first')
  await installTransport(page)
  await send(page, '第一段')
  await expect(page.locator('.answer-name').getByRole('img', { name: 'Vell' })).toHaveText('ell')
  await page.getByRole('button', { name: '拒绝', exact: true }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue('原文')
  await send(page, '第二段')
  await expect(page.getByRole('button', { name: '预览插入' })).toBeVisible()
  await page.getByLabel('段落正文').fill('手动更新')
  await page.getByRole('button', { name: '预览插入' }).click()
  const approve = page.getByRole('button', { name: '插入段落', exact: true })
  await expect(approve).toBeDisabled()
  await page.getByLabel('已核对当前段落').check()
  await approve.click()
  await expect(page.getByLabel('段落正文')).toHaveCount(2)
  await expect(page.getByLabel('段落正文').last()).toHaveValue('建议段落第二段')
  await page.locator('#right').getByRole('button', { name: 'Vell', exact: true }).click()
  await expect(page.getByText('已采纳')).toHaveCount(1)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(page.getByRole('button', { name: '预览插入' })).toHaveCount(0)
  await page.getByRole('button', { name: '撤销插入' }).click()
  await expect(page.getByLabel('段落正文')).toHaveValue('手动更新')
})
test('切换模型延续当前对话，跳过已停止的轮次，停止前锁定设置', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await installTransport(page)
  await send(page, '本机问题')
  await expect(page.getByText('建议段落本机问题')).toBeVisible()
  await send(page, '暂停')
  await page.locator('#left').getByText('设置', { exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/请先停止当前任务/)).toBeVisible()
  await page.getByRole('button', { name: '停止', exact: true }).click()
  await expect(page.getByText('任务已停止')).toBeVisible()
  await configure(page, 'second')
  await send(page, '新问题')
  await expect(page.getByText('建议段落新问题')).toBeVisible()
  const calls = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test-calls')!))
  expect(calls[1].history).toHaveLength(2)
  expect(calls[2].sessionId).toBe(calls[0].sessionId)
  expect(calls[2].history).toEqual(calls[1].history)
  expect(calls[2].history[0].content).toBe('本机问题')
})
test('选句授权不随翻页扩大，未读页面不被引用', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await page.getByText(/打开示例文献/).click()
  const num = page.getByLabel('页码', { exact: true })
  await num.fill('7')
  await num.press('Enter')
  const selection = page.locator('.rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' })
  const select = async () => {
    await selection.selectText()
    await page.locator('.rd-popup').getByText('询问 Vell').click()
    await expect(page.locator('.composer .selected-quote')).toContainText('按需询问时间范围或筛选标准')
    await expect(action(page, '工作范围 · 仅本轮资料')).toBeVisible()
  }
  await select()
  await page.getByRole('button', { name: '取消选区' }).click()
  await expect(action(page, '取消选区')).toHaveCount(0)
  await select()
  await num.fill('6')
  await num.press('Enter')
  await expect(num).toHaveValue('6')
  await expect(action(page, '取消选区')).toHaveCount(0)
  await expect(page.locator('.rd-text span').first()).toBeVisible()
  const chooseSix = async () => {
    await page.locator('[data-page="6"] .rd-text span').filter({ hasText: /\S{3}/ }).first().selectText()
    await page.locator('.rd-popup').getByText('询问 Vell').click()
    await expect(action(page, '取消选区')).toBeVisible()
  }
  await installTransport(page)
  await chooseSix()
  await send(page, '不读')
  await expect(page.getByText('建议段落不读')).toBeVisible()
  await expect(page.locator('#right .cite')).toHaveCount(0)
  await expect(action(page, '取消选区')).toHaveCount(0)
  await chooseSix()
  await send(page, '读取')
  await expect(page.locator('#right .cite')).toContainText('第 6 页')
  await page
    .locator('.exchange')
    .filter({ hasText: '建议段落读取' })
    .getByRole('button', { name: '预览插入' })
    .click()
  await expect(page.getByRole('button', { name: '插入段落与引用' })).toBeEnabled()
})

const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const question = (page: Page) => page.getByLabel('询问 Vell', { exact: true })
async function requests(page: Page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem('test-calls') || '[]')) as Promise<
    {
      prompt: string
      sessionId: string
      history: { content: string }[]
      page?: unknown
      allowSearch?: unknown
    }[]
  >
}

test('问题草稿和自定义模板按项目恢复，变量填入后仍需用户发送', async ({ page }) => {
  await page.goto('/')
  await question(page).press('/')
  await action(page, '管理技能').click()
  await action(page, '新建模板').click()
  await page.getByLabel('模板名称').fill('项目术语')
  await page.getByLabel('模板内容').fill('为{{术语}}列出同义词，保留{{术语}}原文。')
  await action(page, '保存模板').click()
  await action(page, '锁定 项目术语').click()
  await expect(action(page, '删除 项目术语')).toHaveCount(0)
  await action(page, '项目术语').click()
  await expect(action(page, '填入问题')).toBeDisabled()
  await page.getByLabel('术语', { exact: true }).fill('分布偏移')
  await action(page, '填入问题').click()
  const draft = '为分布偏移列出同义词，保留分布偏移原文。'
  await expect(question(page)).toHaveValue(draft)
  const picker = page.locator('#left .proj')
  await picker.click()
  await page.getByLabel('项目名称').fill('空白项目')
  await page.getByRole('dialog').getByRole('button', { name: '新建项目' }).click()
  await expect(question(page)).toHaveValue('')
  await question(page).press('/')
  await action(page, '管理技能').click()
  await expect(action(page, '项目术语')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await question(page).fill('另一个问题')
  await picker.click()
  await action(page, '我的研究').click()
  await expect(question(page)).toHaveValue(draft)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(question(page)).toHaveValue(draft)
  await question(page).press('Control+/')
  await action(page, '管理技能').click()
  await action(page, '解锁 项目术语').click()
  await action(page, '编辑 项目术语').click()
  await page.getByLabel('模板名称').fill('术语对照')
  await action(page, '保存模板').click()
  await page.getByLabel('搜索技能').fill('术语对照')
  await action(page, '删除 术语对照').click()
  await action(page, '确认删除').click()
  await expect(action(page, '术语对照')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange')).toHaveCount(0)
})

test('只发送勾选的笔记和实验，不带运行日志、移除的段落或虚构的 PDF 引用', async ({ page }) => {
  await page.goto('/')
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '评测集仅含 32 篇论文')
  await page.locator('#left').getByText('写作', { exact: true }).click()
  await page.getByLabel('段落正文').fill('待删的独立段落')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  await action(page, '记录实验').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('实验名称').fill('复现一')
  await dialog.getByLabel('参数').fill('样本 32')
  await dialog.getByLabel('结果').fill('准确率 75%')
  await dialog.getByLabel('运行日志').fill('private-log-must-stay-local')
  await action(page, '保存记录').click()
  await configure(page, 'first')
  await installTransport(page)
  await action(page, '本次资料').click()
  await dialog.getByRole('checkbox', { name: /笔记 · 评测集/ }).check()
  await dialog.getByRole('checkbox', { name: '实验 · 复现一' }).check()
  await dialog.getByRole('checkbox', { name: /文稿 · .*第 1 段/ }).check()
  await action(page, '范围预览 · 3').click()
  await expect(dialog).toContainText('准确率 75%')
  await expect(dialog).not.toContainText('private-log-must-stay-local')
  await dialog.getByRole('button', { name: /移除 文稿/ }).click()
  await action(page, '确认范围').click()
  expect(await requests(page)).toHaveLength(0)
  await send(page, '检查一致性')
  await expect(action(page, '预览插入')).toBeVisible()
  await expect(page.locator('#right .cite')).toHaveCount(0)
  await expect(page.locator('.assistant-files')).toHaveCount(0)
  await action(page, '重试').click()
  await expect(question(page)).toHaveValue('检查一致性')
  expect(await requests(page)).toHaveLength(1)
  await action(page, '发送').click()
  await expect(page.locator('.exchange')).toHaveCount(2)
  const [first, second] = await requests(page)
  expect(first.prompt).toContain('评测集仅含 32 篇论文')
  expect(first.prompt).toContain('准确率 75%')
  expect(first.prompt).not.toMatch(/private-log|待删的独立段落/)
  expect(first.page).toBeUndefined()
  expect(second.prompt).toBe('检查一致性')
  expect(JSON.stringify(second.history)).not.toContain('评测集仅含 32 篇论文')
})

test('停止后重试先恢复问题，同一对话自动续聊，新对话隔离旧记录', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await installTransport(page)
  await send(page, '暂停')
  await expect(action(page, '新对话')).toBeDisabled()
  await action(page, '停止').click()
  await action(page, '重试').click()
  await expect(question(page)).toHaveValue('暂停')
  expect(await requests(page)).toHaveLength(1)
  await send(page, '普通问题')
  await expect(page.getByText('建议段落普通问题')).toBeVisible()
  await send(page, '详细解释')
  await expect(page.getByText('建议段落详细解释')).toBeVisible()
  await send(page, '继续提问')
  await expect(page.getByText('建议段落继续提问')).toBeVisible()
  await action(page, '新对话').click()
  await expect(page.locator('.exchange')).toHaveCount(0)
  await send(page, '独立问题')
  await expect(page.getByText('建议段落独立问题')).toBeVisible()
  const calls = await requests(page)
  expect(calls[1].history).toEqual([])
  expect(calls[2].history.map((m) => m.content)).toEqual(['普通问题', '模型回复'])
  expect(calls[3].history.map((m) => m.content)).toEqual(['普通问题', '模型回复', '详细解释', '模型回复'])
  expect(calls[4].sessionId).not.toBe(calls[3].sessionId)
  expect(calls[4].history).toEqual([])
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await action(page, '对话记录').click()
  await page.getByRole('dialog').getByText('暂停').click()
  await expect(page.getByText('建议段落普通问题')).toBeVisible()
  await expect(question(page)).toHaveCount(0)
  await action(page, '返回当前对话').click()
  await expect(page.getByText('建议段落独立问题')).toBeVisible()
})

test('本机模型与手动 Crossref 授权独立，检索开关不传入模型', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await openModelSettings(page)
  const local = page.getByLabel('仅连接本机模型')
  const search = page.getByLabel('允许手动联网检索文献')
  await expect(local).toBeChecked()
  await expect(search).not.toBeChecked()
  await search.check()
  await expect(local).toBeChecked()
  await action(page, '保存设置').click()
  await openModelSettings(page)
  await expect(search).toBeChecked()
  await action(page, '取消').click()
  await installTransport(page)
  await send(page, '检查配置')
  await expect(page.getByText('建议段落检查配置')).toBeVisible()
  expect((await requests(page))[0].allowSearch).toBeUndefined()
})

test('从意见起草到选用答复需要人工确认，不改写已有回复也不自动标记完成', async ({ page }) => {
  await page.goto('/')
  await configure(page, 'first')
  await page.locator('#left').getByText('投稿', { exact: true }).click()
  await action(page, '新建投稿').click()
  await page.getByLabel('期刊或会议').fill('会议甲')
  await action(page, '保存投稿').click()
  await action(page, '添加意见').click()
  await page.getByLabel('审稿意见原文').fill('请说明样本构成。')
  await action(page, '保存意见').click()
  const reply = page.getByLabel('回复草稿')
  await reply.fill('手写回复')
  await installTransport(page)
  await action(page, '起草回复').click()
  expect(await requests(page)).toHaveLength(0)
  await expect(question(page)).toHaveValue(/审稿意见/)
  await action(page, '发送').click()
  await action(page, '选用对话回复').click()
  await expect(page.getByRole('dialog')).toContainText('模型回复')
  await page.keyboard.press('Escape')
  await expect(reply).toHaveValue('手写回复')
  await action(page, '选用对话回复').click()
  await action(page, '追加到回复').click()
  await expect(reply).toHaveValue('手写回复\n\n模型回复')
  await expect(action(page, '标记已处理')).toBeEnabled()
  expect((await requests(page))[0].prompt).toContain('请说明样本构成。')
})

test('投稿信回答回填指定轮次，先核准替换，取消不改原信', async ({ page }) => {
  await page.goto('/')
  await page.getByText('开始写作').click()
  await page.getByLabel('段落正文').fill('当前稿件')
  await configure(page, 'test-letter')
  await page.locator('#left').getByText('投稿', { exact: true }).click()
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await click('新建投稿')
  await page.getByLabel('期刊或会议').fill('投稿目标')
  await click('保存投稿')
  await click('投稿材料')
  await click('投稿信')
  await page.getByLabel('投稿信内容').fill('手写信')
  await click('完成')
  await installTransport(page)
  await click('起草投稿信')
  await page.getByLabel('询问 Vell', { exact: true }).press('Enter')
  await click('用于投稿信')
  const modal = page.getByRole('dialog', { name: '核对投稿信' })
  await expect(modal).toContainText('手写信')
  await expect(modal.getByLabel('拟采用的投稿信')).toHaveValue('模型回复')
  await click('取消')
  await click('用于投稿信')
  await expect(modal).toContainText('手写信')
  await modal.getByLabel('拟采用的投稿信').fill('核对后的新信')
  await click('替换投稿信')
  await expect(page.getByLabel('投稿信内容')).toHaveValue('核对后的新信')
  await click('完成')
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await click('投稿材料')
  await click('投稿信')
  await expect(page.getByLabel('投稿信内容')).toHaveValue('核对后的新信')
})
