import { setup, reads } from './assistantFixture'
import { openSkill } from './openSkill'
import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { openModelSettings } from './openModelSettings'

type Request = { prompt: string; history: unknown[]; page?: unknown }
const button = (root: Locator | Page, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const question = (page: Page) => page.getByLabel('Vell 任务说明', { exact: true })
const calls = (page: Page) =>
  page.evaluate(() => JSON.parse(sessionStorage.getItem('requests') ?? '[]') as Request[])
const original = '复查两种采样方案。'
const opinion = '请补充验证集设置。'

async function transport(page: Page) {
  await page.evaluate(() => {
    const hooks = new Map<number, (data: unknown) => void>()
    let id = 0
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(fn: (data: unknown) => void) {
          hooks.set(++id, fn)
          return id
        },
        unregisterCallback(id: number) {
          hooks.delete(id)
        },
        async invoke(name: string, args: { request: Request; onEvent: { id: number } }) {
          if (name !== 'start_assistant') throw Error(name)
          const { request, onEvent } = args
          const requests = JSON.parse(sessionStorage.getItem('requests') ?? '[]') as Request[]
          requests.push(request)
          sessionStorage.setItem('requests', JSON.stringify(requests))
          const send = hooks.get(onEvent.id)!
          send({ index: 0, message: { ...request, type: 'started' } })
          send({ index: 1, message: { ...request, type: 'delta', text: '本地回复 ' + requests.length } })
          send({ index: 2, message: { ...request, type: 'done' } })
          send({ index: 3, end: true })
        },
      },
    })
  })
}

async function reuseTask(page: Page) {
  await question(page).fill(original)
  await button(page, '用作任务说明').click()
}

test('暂存、互换与重启只保留问题文字，预览与实际发送都隔离记忆、资料和历史', async ({ page }) => {
  await page.goto('/')
  await openModelSettings(page)
  await page.getByLabel('服务地址').fill('http://127.0.0.1:11434/v1')
  await page.getByLabel('模型', { exact: true }).fill('local-test')
  await button(page, '保存设置').click()
  await transport(page)
  await question(page).fill('之前的问答')
  await question(page).press('Enter')
  await button(page, '存为项目记忆').click()
  await page.getByLabel('记忆内容').fill('个人评测习惯')
  await button(page, '保存记忆').click()
  await button(page, '本次资料').click()
  await button(page, '项目记忆').click()
  await page.getByRole('checkbox', { name: '项目记忆 · 1' }).check()
  await button(page, '确认范围').click()
  await reuseTask(page)
  await button(page, '保留原稿').click()
  await expect(question(page)).toHaveValue(original)
  const materials = page.locator('#right .assistant-files')
  await expect(materials).toContainText('项目记忆')
  await button(page, '用作任务说明').click()
  await button(page, '暂存并切换').click()
  const pending = await question(page).inputValue()
  expect(pending).toBe('之前的问答')
  await expect(materials).toHaveCount(0)
  await question(page).fill('临时更改的任务说明')
  await button(page, '用作任务说明').click()
  await expect(button(page, '暂存并切换')).toHaveCount(0)
  await button(page, '替换草稿').click()
  await button(page, '恢复问题').click()
  const restoring = dialog(page, '恢复暂存问题？')
  await expect(restoring).toContainText(original)
  await button(restoring, '取消').click()
  await expect(question(page)).toHaveValue(pending)
  await expect(materials).toHaveCount(0)
  await button(page, '恢复问题').click()
  await button(restoring, '互换问题').click()
  await expect(question(page)).toHaveValue(original)
  await expect(materials).toHaveCount(0)
  const revised = '复查两种采样方案的偏差。'
  await question(page).fill(revised)
  await expect(page.locator('.save-state')).toHaveText('已保存到本机')
  await page.reload()
  await expect(question(page)).toHaveValue(revised)
  await expect(button(page, '恢复问题')).toBeVisible()
  await transport(page)
  await button(page, '本次资料').click()
  const preview = dialog(page, '本次资料')
  await button(preview, '范围预览 · 0').click()
  await expect(preview).toContainText('不附带历史会话')
  await expect(preview).not.toContainText('个人评测习惯')
  await expect(preview).not.toContainText(opinion)
  expect(await calls(page)).toHaveLength(1)
  await button(preview, '取消').click()
  await expect(question(page)).toHaveValue(revised)
  await button(page, '执行任务').click()
  await expect(page.getByText('本地回复 2', { exact: true })).toBeVisible()
  const sent = (await calls(page))[1]
  expect(sent).toMatchObject({ prompt: revised, history: [] })
  expect(sent.page).toBeUndefined()
  await expect(button(page, '工作范围 · 当前项目')).toBeVisible()
  await button(page, '恢复问题').click()
  await expect(question(page)).toHaveValue(pending)
  await expect(materials).toHaveCount(0)
  await expect(button(page, '恢复问题')).toHaveCount(0)
  expect(await calls(page)).toHaveLength(2)
})

test('查看研读范围不清除已选择的文件、选区和未发任务', async ({ page }) => {
  await setup(page)
  await page.getByText(/打开示例文献/).click()
  const number = page.getByLabel('页码', { exact: true })
  await number.fill('7')
  await number.press('Enter')
  const text = page.locator('.rd-sheet[aria-busy=false] .rd-text span').filter({ hasText: '按需询问时间范围或筛选标准，' })
  await expect(text).toBeVisible()
  const selected = page.locator('#right .composer .selected-quote')
  const study = async () => {
    await button(page, '研读文献').click()
    const view = dialog(page, '研读文献')
    await expect(button(view, '翻译')).toContainText('第 7 页')
    await button(view, '关闭').click()
  }
  await button(page, '本次资料').click()
  await button(page, '文件').click()
  await page.getByLabel('从项目选择 PDF').selectOption({ index: 1 })
  await page.getByLabel('资料页码').fill('7')
  await page.getByRole('checkbox', { name: /第 7 页/ }).check()
  await button(page, '确认范围').click()
  await study()
  await expect(button(page, '暂存并切换')).toHaveCount(0)
  await expect(selected).toContainText('第 7 页')
  await question(page).fill(original)
  await text.selectText()
  await page.locator('.rd-selection').getByText('解读选区').click()
  await expect(page.locator('.exchange')).toContainText('合成回复 1')
  expect((await reads(page)).map((p) => p.text)).toEqual([await text.textContent()])
  await study()
  await expect(question(page)).toHaveValue(original)
  await expect(selected).toContainText('第 7 页')
})

test('项目切换隔离草稿和材料，备份副本中的未发问题仅手动取回', async ({ page }) => {
  await setup(page)
  await question(page).fill('当前任务')
  await question(page).press('Enter')
  await expect(page.locator('.exchange')).toContainText('合成回复 1')
  await reuseTask(page)
  await button(page, '暂存并切换').click()
  const current = await question(page).inputValue()
  await page.evaluate(() => {
    Object.assign(window, { isTauri: false })
  })
  const projects = page.locator('#left .proj')
  await projects.click()
  await page.getByLabel('项目名称').fill('文献筛查')
  await button(page.getByRole('dialog'), '新建项目').click()
  await expect(question(page)).toHaveValue('')
  await expect(button(page, '恢复问题')).toHaveCount(0)
  await projects.click()
  await button(page, '我的研究').click()
  await expect(question(page)).toHaveValue(current)
  await expect(button(page, '恢复问题')).toBeVisible()
  await expect(page.locator('#right .assistant-files')).toHaveCount(0)
  await openSkill(page, '备份与恢复')
  const download = page.waitForEvent('download')
  await button(page, '创建备份').click()
  const buffer = await readFile(await (await download).path())
  await page
    .getByLabel('选择备份文件')
    .setInputFiles({ name: 'resume.vell', mimeType: 'application/octet-stream', buffer })
  await button(page, '确认恢复为副本').click()
  await expect(projects).toHaveText('我的研究（副本）')
  await expect(question(page)).toHaveValue('')
  await expect(button(page, '恢复问题')).toHaveCount(0)
  await button(page, '任务记录').click()
  await page.locator('.chat-entry .list-row').first().click()
  await expect(button(page, '用作草稿')).toHaveCount(2)
  await expect(button(page, '重试')).toHaveCount(0)
  await button(page.locator('.exchange').filter({ hasText: original }), '用作草稿').click()
  await expect(question(page)).toHaveValue(original)
  await expect(button(page, '工作范围 · 仅本轮资料')).toBeVisible()
  await expect(page.locator('.exchange')).toHaveCount(0)
  await expect(page.locator('#right .assistant-files')).toHaveCount(0)
})
