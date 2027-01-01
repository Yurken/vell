import { expect, test, type Page } from '@playwright/test'
import { memoryWikiPrompt } from '../src/features/assistant/memoryWiki'
import { button, calls, pastePictures, project, question, setup } from './assistantFixture'
import { fillNote } from './noteEditor'

const scope = 'R28 的训练参数和实测结果'
const manager = (page: Page) => page.getByRole('dialog', { name: '长期记忆', exact: true })
const range = (page: Page) => page.getByRole('textbox', { name: '整理范围' })

async function openWiki(page: Page) {
  await button(page, '长期记忆').click()
  await manager(page).getByRole('button', { name: '整理项目记忆' }).click()
  await expect(range(page)).toBeFocused()
}

async function prepare(page: Page) {
  await openWiki(page)
  await range(page).fill(scope)
  await button(page, '编辑任务说明').click()
}

test('整理项目记忆可从空列表或斜杠搜索进入，范围必填，草稿可编辑或取消', async ({ page }, info) => {
  await setup(page)
  await openWiki(page)
  await expect(button(page, '执行技能')).toHaveCount(0)
  await expect(page.getByLabel('在本次会话中连续使用')).toHaveCount(0)
  await expect(button(page, '编辑任务说明')).toBeDisabled()
  await range(page).fill('   ')
  await expect(button(page, '编辑任务说明')).toBeDisabled()
  await range(page).fill(scope)
  await expect(button(page, '编辑任务说明')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(question(page)).toHaveValue('')
  await button(page, '暗色').click()
  await page.setViewportSize({ width: 700, height: 610 })
  await button(page, '打开 Vell').click()
  await question(page).press('/')
  await page.getByLabel('搜索技能').fill('wiki')
  await button(page, '整理项目记忆').press('Enter')
  await expect(range(page)).toBeFocused()
  await range(page).fill(scope)
  const dialog = page.getByRole('dialog', { name: '选择技能' })
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(button(page, '编辑任务说明')).toBeEnabled()
  await info.attach('整理项目记忆', { body: await dialog.screenshot(), contentType: 'image/png' })
  await button(page, '编辑任务说明').press('Enter')
  await expect(question(page)).toHaveValue(memoryWikiPrompt(scope))
  await expect(question(page)).toBeFocused()
  await question(page).fill('仅整理 R28 实测指标')
  await expect(question(page)).toHaveValue('仅整理 R28 实测指标')
  expect(await calls(page)).toHaveLength(0)
})

test('整理项目记忆保留旧草稿和选区，确认切换后不带入本轮附件', async ({ page }) => {
  await setup(page)
  const old = '先对照这张图校对图例'
  await question(page).fill(old)
  await pastePictures(question(page))
  const pictures = page.getByRole('group', { name: '待发送图片' })
  await expect(pictures).toBeVisible()
  await prepare(page)
  await button(page, '保留原稿').click()
  await expect(question(page)).toHaveValue(old)
  await expect(pictures).toBeVisible()
  await question(page).press('Control+/')
  await page.getByLabel('搜索技能').fill('整理项目记忆')
  await button(page, '整理项目记忆').click()
  await range(page).fill(scope)
  await button(page, '编辑任务说明').click()
  await button(page, '暂存并切换').click()
  await expect(question(page)).toHaveValue(memoryWikiPrompt(scope))
  await expect(pictures).toHaveCount(0)
  await expect(button(page, '工作范围 · 当前项目')).toBeVisible()
  expect(await calls(page)).toHaveLength(0)
  await button(page, '执行任务').click()
  await expect(page.locator('.exchange').last()).toContainText('合成回复 1')
  const [request] = await calls(page)
  expect(request.prompt).toBe(memoryWikiPrompt(scope))
  expect(request.images ?? []).toHaveLength(0)
  expect(request.materialCount ?? 0).toBe(0)
  await button(page, '恢复问题').click()
  await expect(question(page)).toHaveValue(old)
})

test('整理项目记忆不会擅自启用已关闭的项目查阅', async ({ page }) => {
  await setup(page)
  await button(page, '工作范围 · 当前项目').click()
  await page.getByLabel('允许 Vell 查阅当前项目').uncheck()
  await page.keyboard.press('Escape')
  await openWiki(page)
  await range(page).fill(scope)
  await expect(page.getByRole('dialog', { name: '选择技能' })).toContainText('允许 Vell 查阅当前项目')
  await expect(button(page, '编辑任务说明')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(button(page, '工作范围 · 不查项目')).toBeVisible()
  await expect(question(page)).toHaveValue('')
  expect(await calls(page)).toHaveLength(0)
})

test('整理项目记忆先查已有条目，逐条确认笔记和实测出处，取消时保留已完成的条目', async ({ page }) => {
  await setup(page)
  await page.locator('.start-list').getByText('新建笔记').click()
  await fillNote(page, '# R28 训练参数\n显存有限，每批改为 24 个样本。')
  await page.locator('#left').getByText('实验', { exact: true }).click()
  await button(page, '记录实验').click()
  const form = page.getByRole('dialog', { name: '记录实验' })
  await form.getByLabel('实验名称').fill('R28')
  await form.getByRole('textbox', { name: '结果', exact: true }).fill('MRR=0.347')
  await button(page, '保存记录').click()
  // Only the model is simulated. Route every lookup and write through the Vell action session.
  await page.evaluate(() => {
    type Reply = {
      ok: boolean
      result: {
        status?: string
        text?: string
        total?: number
        memoryId?: string
        sources?: { noteId?: string; runId?: string }[]
      }
    }
    let receive: (value: Reply) => void
    window.paperReads.reply = (reply) => receive(reply as Reply)
    window.paperReads.run = async (_request, emit) => {
      const tool = async (name: string, args: object) => {
        const id = crypto.randomUUID()
        const reply = await new Promise<Reply>((resolve) => {
          receive = resolve
          emit({ type: 'workspace_call', id, name, arguments: args })
        })
        emit({ type: 'workspace_result', id, name, ok: reply.ok })
        return reply
      }
      const list = await tool('run_action', { name: 'vell_list_memories', args: {} })
      if (list.result.status === 'cancelled') return []
      if (!list.ok || list.result.total !== 0) throw Error('未能核对已有记忆')
      const noteId = 'note:1'
      const runId = 'run:1'
      const note = await tool('read_project', { id: noteId })
      const run = await tool('read_project', { id: runId })
      const sourceQuote = '显存有限，每批改为 24 个样本。'
      if (!note.result.text?.includes(sourceQuote) || !run.result.text?.includes('MRR=0.347'))
        throw Error('未读到笔记和实测原文')
      const save = (text: string, sources: object[]) =>
        tool('run_action', { name: 'vell_save_memory', args: { text, recall: 'relevant', sources } })
      const invalid = await save('未授权的记录', [{ noteId: 'note:999', sourceQuote }])
      if (invalid.ok) throw Error('未拒绝越权引用')
      const first = await save('R28 训练参数\n每批 24 个样本', [{ noteId, sourceQuote }])
      if (first.result.status !== 'saved' || !first.result.memoryId) throw Error('未收到确认回执')
      const second = await save('R28 实测结果\nMRR=0.347', [{ runId, sourceQuote: 'MRR=0.347' }])
      if (second.result.status !== 'cancelled') throw Error('未收到取消回执')
      return []
    }
  })
  const read = page.getByRole('dialog', { name: '查阅项目记忆' })
  const save = page.getByRole('dialog', { name: '保存项目记忆' })
  await prepare(page)
  expect(await calls(page)).toHaveLength(0)
  await button(page, '执行任务').click()
  await expect(read).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('合成回复 1')
  expect((await project(page)).assistantMemories ?? []).toHaveLength(0)
  await prepare(page)
  await button(page, '执行任务').click()
  await read.getByText('允许本次查阅').click()
  await expect(save).toContainText('显存有限，每批改为 24 个样本。')
  await save.getByText('确认执行').click()
  await expect(save).toContainText('MRR=0.347')
  await page.keyboard.press('Escape')
  await expect(page.locator('.exchange').last()).toContainText('合成回复 2')
  const data = await project(page)
  expect(data.assistantMemories).toMatchObject([
    { text: 'R28 训练参数\n每批 24 个样本', recall: 'relevant', origin: { kind: 'note', id: data.notes[0].id } },
  ])
  await button(page, '长期记忆').press('Enter')
  await manager(page).getByRole('button', { name: '整理项目记忆' }).press('Enter')
  await expect(range(page)).toBeFocused()
})
