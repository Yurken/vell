import { openSkill } from './openSkill'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createProject, newDraft } from '../src/shared/model'
import { project } from './assistantFixture'
import { drop } from './dropFile'
import { projectArchive } from './projectArchive'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const go = (p: Page, label: string) => p.locator('#left .nav').filter({ hasText: label }).first().click()
const title = '同题论文'
const phrase = '按需询问时间范围或筛选标准'

async function start(p: Page) {
  const file = await readFile(resolve('docs/vell-research-plan.pdf'))
  const data = createProject('稿件修订')
  data.view = 'write'
  data.tabs.push('write')
  data.drafts[0].title = '当前稿'
  data.drafts.push(newDraft('合作稿'))
  const id = createHash('sha256').update(file).digest('hex')
  for (const draft of data.drafts) {
    const source = { paperId: 'a'.repeat(64), page: 7, quote: '' }
    const other = { paperId: id, page: 7, quote: '' }
    draft.blocks = [{ id: draft.blocks[0].id, text: draft.title + '观察记录', source, extraSources: [other] }]
    draft.frozenPapers = [source, other].map(({ paperId }) => ({
      id: paperId,
      title,
      year: '',
      authors: '',
      doi: '',
    }))
  }
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  await drop(p, '未完成稿.vell', projectArchive(data).bytes)
  await button(p, '确认恢复为副本').click()
  await expect(p.getByLabel('段落正文').first()).toHaveValue('当前稿观察记录')
  return file
}

async function editBook(p: Page, list: Locator) {
  await button(list, '补全书目').nth(1).click()
  const box = dialog(p, '本稿书目')
  await expect(box.getByLabel('标题')).toHaveValue(title)
  await box.getByLabel('作者').fill('周明')
  await box.getByLabel('年份').fill('2024')
  await button(box, '保存到本稿').click()
  await expect(box).toHaveCount(0)
  await expect(button(list, '补全书目')).toHaveCount(1)
}

async function attach(p: Page, list: Locator, buffer: Buffer) {
  await button(list, '补入原件').nth(1).click()
  const box = dialog(p, '补入原件')
  await box
    .getByLabel('选择引用原件')
    .setInputFiles({ name: title + '.pdf', mimeType: 'application/pdf', buffer })
  await expect(box).toHaveCount(0)
  await expect(button(list, '补入原件')).toHaveCount(1)
}

async function quote(p: Page, list: Locator) {
  await button(list, '补选原句').click()
  const box = dialog(p, '补选原句')
  const submit = button(box, '补回原句')
  await expect(submit).toBeDisabled()
  const field = box.getByLabel('本页文字')
  await expect(field).toHaveValue(new RegExp(phrase))
  await field.evaluate((el: HTMLTextAreaElement, text) => {
    const start = el.value.indexOf(text)
    el.focus()
    el.setSelectionRange(start, start + text.length)
    document.dispatchEvent(new Event('selectionchange'))
    el.dispatchEvent(new Event('select', { bubbles: true }))
  }, phrase)
  await expect(box.locator('blockquote')).toHaveText(phrase)
  await submit.click()
  await expect(box).toHaveCount(0)
  await expect(button(list, '补选原句')).toHaveCount(0)
}

test('校验中修复非当前稿，同题同页仅改第二篇，缺 PDF 时可先补全书目', async ({ page: p }) => {
  const file = await start(p)
  await openSkill(p, '文稿校验')
  const list = dialog(p, '文稿校验')
  await list.getByLabel('选择文稿').selectOption({ label: '合作稿' })
  await expect(button(list, '补选原句')).toHaveCount(0)
  await editBook(p, list)
  const next = list.getByRole('button', { name: /引用 2.*仅有页码/ })
  await expect(next).toBeFocused()
  await attach(p, list, file)
  await expect(next).toBeFocused()
  await quote(p, list)
  await expect(list.getByRole('button', { name: /引用 1.*仅有页码/ })).toBeFocused()
  await button(list, '关闭').click()
  const data = await project(p)
  const draft = data.drafts.find((d) => d.title === '合作稿')!
  const original = data.drafts.find((d) => d.title === '当前稿')!
  expect(data.draftId).toBe(original.id)
  expect(original.frozenPapers?.[1].year).toBe('')
  expect(original.blocks[0].extraSources?.[0].quote).toBe('')
  expect(draft.frozenPapers?.map((f) => f.year)).toEqual(['', '2024'])
  expect(draft.blocks[0].source?.quote).toBe('')
  expect(draft.blocks[0].extraSources?.[0]).toMatchObject({ quote: phrase, page: 7 })
  expect(draft.blocks[0].text).toBe('合作稿观察记录')
})

test('投稿预审连续修改保留预审意见与已送审版本，归档轮次无法回写', async ({ page: p }) => {
  const file = await start(p)
  await go(p, '投稿')
  await button(p, '新建投稿').click()
  await p.getByLabel('期刊或会议').fill('方法论研究')
  await button(p, '保存投稿').click()
  await button(p, '保存送审稿').click()
  await button(dialog(p, '送审稿'), '关闭').click()
  const list = dialog(p, '投稿材料')
  await button(p, '投稿材料').click()
  await button(list, '预审意见').click()
  await list.getByLabel('预审意见内容').fill('补核引用位置')
  await attach(p, list, file)
  await editBook(p, list)
  await expect(list.getByRole('button', { name: /引用 2.*仅有页码/ })).toBeFocused()
  await quote(p, list)
  await expect(list.getByLabel('预审意见内容')).toHaveValue('补核引用位置')
  await button(list, '完成').click()
  await button(p, '新建返修轮次').click()
  await button(p, '开始下一轮').click()
  await button(p, '上一轮').click()
  await button(p, '投稿材料').click()
  await button(list, '预审意见').click()
  await expect(list).toContainText('按本轮送审稿核对')
  await expect(list).toContainText('引用与书目 · 4 项待核对')
  await expect(button(list, '补全书目')).toHaveCount(0)
  await expect(button(list, '补选原句')).toHaveCount(0)
  await expect(list.getByLabel('预审意见内容')).not.toBeEditable()
})

test('窄窗核对引用可依次补书目、原件、原句，新增原句默认不发送', async ({ page: p }) => {
  const file = await start(p)
  await button(p, '写作工具').click()
  await button(p, '核对引用').click()
  const list = dialog(p, '写作工具')
  await p.setViewportSize({ width: 560, height: 760 })
  await editBook(p, list)
  await expect(button(list, '补入原件').nth(1)).toBeFocused()
  await attach(p, list, file)
  await expect(button(list, '补选原句')).toBeFocused()
  await quote(p, list)
  await expect(list).toContainText(phrase)
  await expect(list.getByRole('checkbox', { name: /引用 2 · 同题论文 · 第 7 页/ })).not.toBeChecked()
  await expect(list).toContainText('仅正文')
  const overflow = await list.evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await expect(p.locator('.exchange')).toHaveCount(0)
})
