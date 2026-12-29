import { expect, it } from 'vitest'
import { createProject, newBlock, newDraft, type Source } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { sourceAt } from '../reader/shared'
import { updateDraftTimes } from '../research/timeline'
import { DraftHistory } from './history'
import { makeSnapshot } from './shared'
import { undoChange } from './passage'
import { applyQuoteRepair, quoteRepairTarget, quoteSelectionIssue, quoteSlot } from './quoteRepair'

const id = 'a'.repeat(64)
const citation = { paperId: id, page: 7 }
const text = '原句一。  第二\n行。原句一。'
const quote = sourceAt(id, 7, text, { start: 4, end: 11 })!
const first = sourceAt(id, 7, text, { start: 0, end: 4 })!
const rect = { x: 0, y: 0, w: 0.5, h: 0.5 }

function fixture() {
  const p = createProject('项目')
  const paper = createPaper(id, '本地标题.pdf', 400)
  p.papers.push(paper)
  const d = newDraft('非当前稿')
  p.drafts.push(d)
  const b = { ...newBlock('原文支持的观点'), source: { ...citation, quote: '' }, extraSources: [first] }
  d.blocks = [b, newBlock('后文')]
  d.cursor = { blockId: d.blocks[1].id, offset: 1 }
  d.frozenPapers = [{ id, title: '原始题名', authors: 'Li', year: '2020', doi: '' }]
  d.lastInsert = { id: b.id, text: b.text, after: 'x' }
  d.versions = [makeSnapshot(d, p)]
  p.submissions.push({
    id: 's',
    draftId: d.id,
    venue: '学报',
    status: '已投稿',
    comments: [],
    deadline: '',
    snapshot: makeSnapshot(d, p),
  })
  const { target } = quoteRepairTarget(p, d, b.id, citation)!
  return { p, d, b, paper, target }
}

it('只补指定稿件一处页码，选择的行内空白按阅读器归一化，正文、光标、冻结稿和当前稿不变', () => {
  const { p, d, b, target } = fixture()
  const before = structuredClone(p)
  expect(target.title).toBe('原始题名')
  expect(applyQuoteRepair(p, target, text, quote)).toBe(true)
  expect(b.source).toEqual({ ...citation, start: 6, end: 11, quote: '第二 行。' })
  expect(b.extraSources).toEqual([first])
  expect(p.draftId).toBe(before.draftId)
  expect(p.drafts[0]).toEqual(before.drafts[0])
  expect(d.cursor).toEqual(before.drafts[1].cursor)
  expect(d.versions).toEqual(before.drafts[1].versions)
  expect(p.submissions).toEqual(before.submissions)
  expect(d.lastInsert).toBeUndefined()
  expect(applyQuoteRepair(p, target, text, quote)).toBe(false)

  const history = new DraftHistory()
  updateDraftTimes(before, p, (old, next) => history.track(before, p, old, next))
  expect(history.can(p, 'undo')).toBe(false)
  p.draftId = d.id
  history.travel(p, 'undo')
  expect(d.blocks).toEqual(before.drafts[1].blocks)
  history.travel(p, 'redo')
  expect(d.blocks[0].source).toEqual(quote)
  undoChange(d, [])
  expect(d.blocks).toEqual(before.drafts[1].blocks)
})

it('同页的多个空锚点只替换点中的一处，已选位置不允许重复，同句的不同位置可以单独选取', () => {
  const { p, d, b } = fixture()
  const empty: Source = { ...citation, quote: '' }
  b.extraSources.push(empty)
  const { target } = quoteRepairTarget(p, d, b.id, empty)!
  expect(quoteSelectionIssue(target, text, first)).toContain('已引用')
  expect(applyQuoteRepair(p, target, text, first)).toBe(false)
  const last = sourceAt(id, 7, text, { start: 11, end: text.length })!
  expect(last.quote).toBe(first.quote)
  expect(applyQuoteRepair(p, target, text, last)).toBe(true)
  expect(b.extraSources).toEqual([first, last])
  expect(b.source.quote).toBe('')
})

it('仅普通页码可修复，已有原句、框选、文字标注、无原件、无效页码、非项目稿均不提供入口', () => {
  const { p, b, d, paper } = fixture()
  const empty = b.source
  for (const s of [
    first,
    { ...empty, rect },
    { ...empty, rect, textRegion: true },
    { ...empty, textRegion: true },
  ]) {
    const block = { ...b, source: s }
    expect(quoteSlot(paper, block, citation)).toBeUndefined()
  }
  expect(quoteSlot(paper, b, first)).toBeUndefined()
  expect(quoteSlot(undefined, b, citation)).toBeUndefined()
  expect(quoteRepairTarget(p, structuredClone(d), b.id, citation)).toBeUndefined()
  for (const page of [0, -1, 1.5, NaN, Infinity]) {
    const source = { ...empty, page }
    expect(quoteSlot(paper, { ...b, source }, source)).toBeUndefined()
  }
})

it('不接受别页、其他文献、替换文字、越界、空选区或超长选区', () => {
  const { p, target } = fixture()
  const before = structuredClone(p)
  for (const change of [
    { page: 8 },
    { paperId: 'b'.repeat(64) },
    { quote: '自填文字' },
    { start: -1 },
    { end: 35 },
    { start: 1.5 },
    { end: quote.start },
    { quote: '' },
    { rect },
  ])
    expect(applyQuoteRepair(p, target, text, { ...quote, ...change })).toBe(false)
  const long = 'A'.repeat(12001)
  expect(applyQuoteRepair(p, target, long, { ...citation, quote: long, start: 0, end: long.length })).toBe(
    false,
  )
  expect(p).toEqual(before)
})

it('切换项目或当前稿、目标段落被编辑或删除、页码变化或原件失效时，拒绝过期确认', () => {
  for (const change of [
    ({ p }: ReturnType<typeof fixture>) => {
      p.id = 'other'
    },
    ({ p, d }: ReturnType<typeof fixture>) => {
      p.draftId = d.id
    },
    ({ b }: ReturnType<typeof fixture>) => {
      b.text += '新文字'
    },
    ({ b }: ReturnType<typeof fixture>) => {
      b.source.page++
    },
    ({ b }: ReturnType<typeof fixture>) => {
      b.extraSources = []
    },
    ({ d }: ReturnType<typeof fixture>) => {
      d.blocks.shift()
    },
    ({ d }: ReturnType<typeof fixture>) => {
      d.frozenPapers![0].title = '修改后的题名'
    },
    ({ p }: ReturnType<typeof fixture>) => {
      p.papers = []
    },
    ({ paper }: ReturnType<typeof fixture>) => {
      paper.size++
    },
  ]) {
    const data = fixture()
    change(data)
    const before = structuredClone(data.p)
    expect(applyQuoteRepair(data.p, data.target, text, quote)).toBe(false)
    expect(data.p).toEqual(before)
  }
})
