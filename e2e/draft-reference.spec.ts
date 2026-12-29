import { expect, test, type Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { createProject } from '../src/shared/model'
import { button, project } from './assistantFixture'
import { drop } from './dropFile'
import { projectArchive } from './projectArchive'
import { metadataPaper, doi } from './metadataPaper'

const first = metadataPaper('first.pdf', 'first')
const second = metadataPaper('second.pdf', 'second')
const sources = [first, second].map((f) => ({
  paperId: createHash('sha256').update(f.buffer).digest('hex'),
  page: 1,
  quote: '',
}))
const editor = (p: Page) => p.getByRole('dialog', { name: '本稿书目', exact: true })
const cites = (p: Page) => p.locator('.manuscript .cite')
async function openDraft(p: Page, missing = false) {
  await p.goto('/')
  await expect(p.getByText('开始写作')).toBeVisible()
  const source = createProject('交流稿')
  source.view = 'write'
  source.tabs.push('write')
  const [a, b] = sources
  const d = source.drafts[0]
  d.title = '方法核对'
  d.blocks = [
    { id: 'before', text: '合并引用', source: a, extraSources: [b] },
    { id: 'after', text: '重复引用', source: b },
  ]
  d.frozenPapers = sources.slice(0, missing ? 1 : 2).map(({ paperId }, i) => ({
    id: paperId,
    title: '原稿题名',
    authors: i ? '' : '甲',
    year: i ? '' : '2023',
    doi: '',
    bibKey: i ? 'Second' : 'First',
  }))
  await drop(p, '交流稿.vell', projectArchive(source).bytes)
  await button(p, '确认恢复为副本').click()
  await expect(p.getByLabel('段落正文').first()).toHaveValue('合并引用')
}

async function bibliography(p: Page) {
  await button(p, '写作工具').click()
  await button(p, '书目').click()
}
async function supplySecond(p: Page) {
  await cites(p).last().click()
  await p.getByLabel('选择引用原件').setInputFiles(second)
  await expect(cites(p).last()).not.toContainText('补入原件')
}

test('书目可在缺 PDF 时更正，同名引用同步、旧版独立、拒绝撞键，撤销和重新打开后导出维持一致', async ({
  page: p,
}) => {
  await openDraft(p)
  const original = (await project(p)).drafts[0]
  await bibliography(p)
  await button(p, '补全书目').click()
  const form = editor(p)
  await expect(form.getByLabel('引用键')).toHaveValue('Second')
  await expect(button(p, '保存到本稿')).toBeDisabled()
  await form.getByLabel('标题').fill('修订题名')
  await form.getByLabel('作者').fill('周言')
  await form.getByLabel('年份').fill('2024')
  await form.getByLabel('引用键').fill('fIrSt')
  await expect(form.getByRole('alert')).toContainText('本稿已使用该引用键')
  await expect(button(p, '保存到本稿')).toBeDisabled()
  await form.getByLabel('引用键').fill('Zhou24')
  await form.getByLabel('DOI').fill('https://doi.org/10.1234/a')
  await p.keyboard.press('Escape')
  await button(p, '继续编辑').click()
  await expect(form.getByLabel('DOI')).toBeFocused()
  await button(p, '保存到本稿').click()
  await expect(form).toHaveCount(0)
  await p.keyboard.press('Escape')
  await expect(cites(p).filter({ hasText: '修订题名' })).toHaveCount(2)
  const saved = (await project(p)).drafts[0]
  expect(saved.versions[0].papers).toEqual(original.frozenPapers)
  expect(saved.frozenPapers?.[0]).toEqual(original.frozenPapers?.[0])
  expect(saved.frozenPapers?.[1]).toMatchObject({
    title: '修订题名',
    authors: '周言',
    year: '2024',
    bibKey: 'Zhou24',
    doi: '10.1234/a',
  })
  expect(saved.blocks).toEqual(original.blocks)
  await button(p, '撤销依据更新').click()
  await expect(cites(p).filter({ hasText: '[2] 原稿题名' })).toHaveCount(2)
  await button(p, '重做编辑').click()
  expect((await project(p)).drafts[0].frozenPapers).toEqual(saved.frozenPapers)
  await p.reload()
  await expect(cites(p).last()).toContainText('修订题名')
  await p.locator('.writing').getByRole('button', { name: 'LaTeX' }).click()
  await expect(p.locator('.tex')).toContainText('\\bibitem{Zhou24} 周言. 修订题名. 2024')
})

test('书目完全缺失可以补录，放弃后不生成快照，后续补回原件仍保持手动值', async ({ page: p }) => {
  await openDraft(p, true)
  await bibliography(p)
  await button(p, '补全书目').click()
  const form = editor(p)
  await expect(form.getByLabel('标题')).toHaveValue('')
  await form.getByLabel('标题').fill('不要保留')
  await button(p, '取消').click()
  await button(p, '放弃更改').click()
  expect((await project(p)).drafts[0].versions).toHaveLength(0)
  await button(p, '补全书目').click()
  await form.getByLabel('标题').fill('补录书目')
  await button(p, '保存到本稿').click()
  await expect(form).toHaveCount(0)
  await p.keyboard.press('Escape')
  await supplySecond(p)
  expect((await project(p)).papers[0].title).toBe('补录书目')
})

test('校验后离线识别仅填入确认字段，与同一份原件的库记录逐项对照', async ({ page: p }) => {
  await openDraft(p)
  await supplySecond(p)
  const before = (await project(p)).papers[0]
  await bibliography(p)
  await button(p, '补全书目').click()
  await button(p, '离线识别书目').click()
  const preview = p.getByRole('dialog', { name: '离线识别书目' })
  await expect(preview.getByRole('checkbox', { name: /作者/ })).toBeChecked()
  await expect(preview.getByRole('checkbox', { name: /标题/ })).not.toBeChecked()
  await button(p, '填入选中字段').click()
  const form = editor(p)
  await expect(form.getByLabel('作者')).toHaveValue('Grace Lee')
  await expect(form.getByLabel('DOI')).toHaveValue(doi)
  await expect(form.getByLabel('年份')).toHaveValue('2023')
  await expect(form.getByLabel('标题')).toHaveValue('原稿题名')
  await form.getByLabel('标题').fill('暂拟标题')
  await button(p, '对照文献库').click()
  const match = p.getByRole('dialog', { name: '对照文献库' })
  await expect(match).toContainText('原值 · 暂拟标题')
  await expect(match.getByRole('checkbox', { name: /标题/ })).not.toBeChecked()
  await match.getByRole('checkbox', { name: /标题/ }).check()
  await button(p, '填入选中字段').click()
  await expect(form.getByLabel('标题')).toHaveValue('原稿题名')
  await button(p, '保存到本稿').click()
  const saved = await project(p)
  expect(saved.papers[0]).toEqual(before)
  expect(saved.drafts[0].frozenPapers?.[1]).toMatchObject({
    title: '原稿题名',
    authors: 'Grace Lee',
    year: '2023',
    doi,
  })
})

test('正文中替换附加引用的页码占位，同页其他引用不跟着填写，在来源栏可续选并逐次撤销', async ({
  page: p,
}) => {
  await openDraft(p)
  await supplySecond(p)
  const before = (await project(p)).drafts[0].blocks
  const fillQuote = async () => {
    const popup = p.getByRole('dialog', { name: '补选原句', exact: true })
    const text = popup.getByLabel('本页文字')
    const save = button(p, '补回原句')
    await expect(text).toHaveValue(/Anchored evidence second/)
    await expect(save).toBeDisabled()
    await text.focus()
    await text.press('Control+Home')
    await text.press('Home')
    for (let i = 0; i < 8; i++) await text.press('Shift+ArrowRight')
    await expect(popup.locator('blockquote')).toHaveText('Anchored')
    await save.click()
    await expect(popup).toHaveCount(0)
  }
  const pick = p.locator('.manuscript').getByRole('button', { name: '补选原句' })
  await expect(pick).toHaveCount(2)
  await pick.first().click()
  await fillQuote()
  await expect(cites(p).nth(1)).toBeFocused()
  const updated = (await project(p)).drafts[0].blocks
  expect(updated[0].source).toEqual(before[0].source)
  expect(updated[0].extraSources?.[0]).toMatchObject({ ...sources[1], quote: 'Anchored', start: 0, end: 8 })
  expect(updated[1]).toEqual(before[1])
  await p.locator('.writebar').getByRole('button', { name: '来源', exact: true }).click()
  const sidebar = p.locator('.side-note')
  await expect(sidebar.first().locator('blockquote')).toHaveText('Anchored')
  await sidebar.last().getByRole('button', { name: '补选原句' }).click()
  await fillQuote()
  await expect(pick).toHaveCount(0)
  await button(p, '撤销修改').click()
  await expect(pick).toHaveCount(1)
  await button(p, '撤销修改').click()
  expect((await project(p)).drafts[0].blocks).toEqual(before)
  await button(p, '重做编辑').click()
  await expect(cites(p).nth(1)).toHaveAttribute('title', 'Anchored')
})
