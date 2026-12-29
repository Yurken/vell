import { openSkill } from './openSkill'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createProject } from '../src/shared/model'
import { project } from './assistantFixture'
import { blankPaper } from './blankPaper'
import { drop } from './dropFile'
import { projectArchive } from './projectArchive'

const button = (root: Page | Locator, name: string) => root.getByRole('button', { name, exact: true })
const go = (p: Page, label: string) => p.locator('#left .nav').filter({ hasText: label }).first().click()
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name, exact: true })
const hash = (tag: string) => createHash('sha256').update(blankPaper(tag)).digest('hex')
const missing = (list: Locator) => list.getByRole('button', { name: /原文缺失/ })

async function openCopy(p: Page) {
  const data = createProject('合作稿')
  data.view = 'write'
  data.tabs.push('write')
  const d = data.drafts[0]
  const sources = ['first', 'second', 'third'].map((tag) => ({ paperId: hash(tag), page: 1, quote: '' }))
  d.title = '观察报告'
  d.blocks = [{ id: 'body', text: '观察结果有待讨论。', source: sources[0], extraSources: sources.slice(1) }]
  d.frozenPapers = sources.map(({ paperId }, index) => ({
    id: paperId,
    title: '同一篇名',
    authors: index === 1 ? '' : '甲',
    year: '2025',
    doi: '',
  }))
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  await drop(p, '副本.vell', projectArchive(data).bytes)
  await button(p, '确认恢复为副本').click()
  await expect(p.getByLabel('段落正文').first()).toHaveValue(d.blocks[0].text)
}

async function addSecond(p: Page, list: Locator) {
  await button(list, '补入原件').nth(1).click()
  const box = dialog(p, '补入原件')
  await box.getByLabel('选择引用原件').setInputFiles({
    name: '同一篇名.pdf',
    mimeType: 'application/pdf',
    buffer: blankPaper('second'),
  })
  await expect(box).toHaveCount(0)
  await expect(list).toBeVisible()
}

test('文稿校验返回同段同名同页第二篇，补入后聚焦该篇仍需补充的书目', async ({ page: p }) => {
  await openCopy(p)
  await openSkill(p, '文稿校验')
  const list = dialog(p, '文稿校验')
  await expect(missing(list)).toHaveCount(3)
  await missing(list).nth(1).click()
  await button(p, '返回校验').click()
  await expect(missing(list).nth(1)).toBeFocused()
  await addSecond(p, list)
  await expect(missing(list)).toHaveCount(2)
  await expect(list.getByRole('button', { name: /书目信息不全/ })).toBeFocused()
  await expect(list.getByRole('button', { name: /仅有页码/ })).toHaveCount(3)
  await expect(button(list, '补入原件')).toHaveCount(2)
  await button(list, '关闭').click()
  expect((await project(p)).papers.map((f) => f.id)).toEqual([hash('second')])
})

test('预审按文献返回同一问题，归档后只读冻结书目，不转向当前稿补入原件', async ({ page: p }) => {
  await openCopy(p)
  await go(p, '投稿')
  await button(p, '新建投稿').click()
  await p.getByLabel('期刊或会议').fill('评测方法学刊')
  await button(p, '保存投稿').click()
  const list = dialog(p, '投稿材料')
  await button(p, '投稿材料').click()
  await button(list, '预审意见').click()
  await list.getByLabel('预审意见内容').fill('原稿待核对')
  await missing(list).nth(2).click()
  await button(p, '返回预审').click()
  await expect(missing(list).nth(2)).toBeFocused()
  await addSecond(p, list)
  await expect(list.getByRole('button', { name: /书目信息不全/ })).toBeFocused()
  await expect(list.getByLabel('预审意见内容')).toHaveValue('原稿待核对')
  await button(list, '完成').click()
  await button(p, '保存送审稿').click()
  await button(dialog(p, '送审稿'), '关闭').click()
  await button(p, '新建返修轮次').click()
  await button(p, '开始下一轮').click()
  await button(p, '上一轮').click()
  await button(p, '投稿材料').click()
  await button(list, '预审意见').click()
  await expect(list).toContainText('按本轮送审稿核对')
  await expect(list).toContainText('引用与书目 · 4 项待核对')
  await expect(list).not.toContainText('原文缺失')
  await expect(button(list, '补入原件')).toHaveCount(0)
  await expect(list.getByRole('button', { name: /书目信息不全|仅有页码/ })).toHaveCount(0)
  await expect(list.getByLabel('预审意见内容')).not.toBeEditable()
})

test('核对引用中补入 PDF 不产生摘录，不自动授予模型材料', async ({ page: p }) => {
  await openCopy(p)
  await button(p, '写作工具').click()
  await button(p, '核对引用').click()
  const list = dialog(p, '写作工具')
  await expect(list).toContainText('引用 2 · 同一篇名 · 第 1 页')
  await addSecond(p, list)
  await expect(list).toContainText('引用 3 · 同一篇名 · 第 1 页')
  await expect(button(list, '补入原件')).toHaveCount(2)
  await expect(list.getByRole('checkbox')).toHaveCount(0)
  await expect(list).toContainText('仅有页码')
  await expect(list).toContainText('仅正文')
  await expect(p.locator('.exchange')).toHaveCount(0)
})

test('正文与书目用相同序号区分同名同页文献，只补选中的第二篇', async ({ page: p }) => {
  await openCopy(p)
  const citations = p.locator('.paragraph .cite')
  await expect(citations).toHaveCount(3)
  for (const i of [0, 1, 2]) await expect(citations.nth(i)).toContainText('[' + (i + 1) + '] 同一篇名')
  await citations.nth(1).click()
  const box = dialog(p, '补入原件')
  await expect(box).toContainText('[2] 同一篇名')
  await box.getByLabel('选择引用原件').setInputFiles({
    name: '改名论文.pdf',
    mimeType: 'application/pdf',
    buffer: blankPaper('second'),
  })
  await expect(box).toHaveCount(0)
  await expect(citations.nth(1)).toContainText('[2] 同一篇名')
  await expect(citations.nth(1)).not.toContainText('补入原件')
  await expect(citations.filter({ hasText: '补入原件' })).toHaveCount(2)
  expect((await project(p)).papers[0].title).toBe('同一篇名')
})
