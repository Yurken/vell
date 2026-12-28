import { describe, expect, it } from 'vitest'
import { createProject, newBlock, newDraft, type Source } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { linkPapers, unlinkPapers } from './merge'
import { versionImpact } from './versionImpact'
import { matchVersion, readVersion, versionIssue, maxPages, pageLimit, maxChars } from './versionMatch'
import { confirmReview, prepareReview, type Approval } from './versionReview'

const original = 'Stable pH 7.0'
const anchor: Source = { paperId: 'old', page: 1, start: 0, end: original.length, quote: original }
const doc = (pages: string[], id = 'old') => ({
  id,
  count: pages.length,
  read: async (page: number) => pages[page - 1],
})
const read = (pages: string[], old = original) =>
  readVersion(doc([old]), [1], doc(pages, 'new'), new AbortController().signal, () => {})
const find = async (pages: string[], source = anchor, old = original) =>
  matchVersion(await read(pages, old), source, 'new')

describe('cross-version match', () => {
  it('maps a unique phrase into the new document using actual UTF-16 offsets', async () => {
    const newText = '🌍\nStable  pH\n7.0!'
    const { candidate } = await find(['Cover', newText])
    expect(candidate).toEqual({ ...anchor, paperId: 'new', page: 2, start: 3, end: newText.length - 1 })
    expect(await find(['Cover', newText], { paperId: 'old', page: 1, quote: original })).toMatchObject({
      candidate,
    })
  })
  it('does not infer anchors for OCR, drawings, page links or numbers', () => {
    expect(versionIssue({ ...anchor, textRegion: true })).toContain('OCR')
    expect(versionIssue({ ...anchor, rect: { x: 0, y: 0, w: 1, h: 1 } })).toContain('框选')
    expect(versionIssue({ ...anchor, quote: '' })).toContain('缺少原句')
    expect(versionIssue({ ...anchor, quote: '12.345' })).toContain('数字')
  })
  it('rejects a stale span or ambiguous legacy source', async () => {
    expect((await find([original], { ...anchor, start: 1 })).reason).toContain('旧版')
    expect((await find([original], { ...anchor, page: 2 })).reason).toContain('旧版')
    expect(
      (await find([original], { paperId: 'old', page: 1, quote: original }, original + original)).reason,
    ).toContain('旧版')
  })
  it('never accepts a partial token, spelling, numerical or punctuation change', async () => {
    for (const quote of [
      'Stable PH 7.0',
      'Stable pH 7.1',
      'Stable pH 7,0',
      'Stable pH 7.00',
      'UnStable pH 7.0',
      'StablepH 7.0',
    ])
      expect((await find([quote])).candidate).toBeUndefined()
  })
  it('counts overlaps, repeated occurrences and cross-page phrases', async () => {
    expect((await find([original, original])).reason).toContain('多处')
    expect((await find([original, 'Stable', 'pH 7.0'])).reason).toContain('多处')
    expect((await find(['Stable', 'pH 7.0'])).reason).toContain('跨页')
    expect((await find(['aaaaa'], { ...anchor, quote: 'aaaa', end: 4 }, 'aaaa')).reason).toContain('多处')
  })
  it('refuses partial results on unreadable pages and enforces page and character budgets', async () => {
    await expect(read([original, ' '])).rejects.toThrow('第 2 页')
    await expect(read(Array<string>(maxPages + 1).fill('a'))).rejects.toThrow('超过')
    await expect(read(['a'.repeat(pageLimit + 1)])).rejects.toThrow('文字上限')
    await expect(
      read(Array<string>(1 + Math.ceil(maxChars / pageLimit)).fill('a'.repeat(pageLimit))),
    ).rejects.toThrow('文字上限')
    await expect(
      readVersion(
        doc([original]),
        [1],
        {
          id: 'new',
          count: 1,
          read: async () => {
            throw Error()
          },
        },
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow('第 1 页读取失败')
  })
  it('aborts after a partial document without returning any matches', async () => {
    const c = new AbortController()
    let progress = 0
    await expect(
      readVersion(doc([original]), [1], doc([original, 'another page'], 'new'), c.signal, (n) => {
        progress = n
        if (n === 2) c.abort()
      }),
    ).rejects.toThrow()
    expect(progress).toBe(2)
  })
})
function approve(value: Approval | string) {
  if (typeof value === 'string') throw Error(value)
  return value
}
async function setup() {
  const p = createProject('本项目')
  const a = createPaper('old', 'original.pdf', 10)
  const b = createPaper('new', 'revised.pdf', 20)
  a.annotations = [{ id: 'mark', source: anchor, note: '手工备注', kind: 'underline', color: 'blue' }]
  p.papers.push(a, b)
  linkPapers(p, a.id, b.id)
  const pair = { projectId: p.id, from: a.id, to: b.id }
  const data = await read(['Cover', 'Details: ' + original])
  const candidate = matchVersion(data, anchor, pair.to).candidate!
  const d = p.drafts[0]
  const block = { ...newBlock('人工修订的段落'), source: anchor }
  d.blocks = [block, newBlock('写作位置')]
  d.cursor = { blockId: d.blocks[1].id, offset: 1 }
  const request = { pair, origin: anchor, candidate }
  const mark = approve(prepareReview(p, { ...request, action: { annotationId: 'mark' } }))
  const draft = approve(prepareReview(p, { ...request, action: { draftId: d.id, blockId: block.id } }))
  return { p, a, b, data, candidate, d, block, mark, draft }
}
describe('version review transactions', () => {
  it('copies one mark and appends one source without modifying previous anchors or cursor', async () => {
    const { p, a, b, data, candidate, d, block, mark, draft } = await setup()
    const before = structuredClone(p)
    expect(confirmReview(p, mark, data)).toBe('')
    expect(confirmReview(p, draft, data)).toBe('')
    expect(b.annotations).toEqual([{ ...a.annotations![0], id: expect.any(String), source: candidate }])
    expect(b.annotations![0].id).not.toBe('mark')
    expect(a).toEqual(before.papers[0])
    expect(d.cursor).toEqual(before.drafts[0].cursor)
    expect(d.lastRewrite?.before).toEqual(before.drafts[0].blocks[0])
    expect(block).toEqual({ ...before.drafts[0].blocks[0], extraSources: [candidate] })
    expect(confirmReview(p, mark, data)).toContain('已有标注')
    expect(confirmReview(p, draft, data)).toContain('已引用')
    expect(b.annotations).toHaveLength(1)
  })
  it('requires the same project, linked files, candidate and active draft', async () => {
    const { p, a, b, data, mark, draft } = await setup()
    const other = structuredClone(p)
    other.id = 'other'
    expect(confirmReview(other, mark, data)).toContain('关联已变化')
    expect(other.papers[1].annotations).toBeUndefined()
    expect(confirmReview(p, mark, { ...data, to: 'different' })).toContain('已变化')
    expect(confirmReview(p, mark, await read(['other', original]))).toContain('已变化')
    const d = newDraft('其他文稿')
    p.drafts.push(d)
    p.draftId = d.id
    expect(confirmReview(p, draft, data)).toContain('当前稿')
    expect(p.draftId).toBe(d.id)
    unlinkPapers(p, a.id, b.id)
    expect(confirmReview(p, mark, data)).toContain('关联已变化')
    expect(b.annotations).toBeUndefined()
  })
  it('retains newer manual changes on both sides', async () => {
    const { p, a, b, data, candidate, mark, draft, block } = await setup()
    a.annotations![0].note = '刚写的备注'
    block.text = '修改后的段落'
    expect(confirmReview(p, mark, data)).toContain('已变化')
    expect(confirmReview(p, draft, data)).toContain('已变化')
    b.annotations = [
      { id: 'other', note: '新版备注', source: { ...candidate, quote: 'Stable', end: candidate.start! + 6 } },
    ]
    expect(confirmReview(p, mark, data)).toContain('已有标注')
    expect(block.text).toBe('修改后的段落')
    expect(block.extraSources).toBeUndefined()
    expect(b.annotations[0].note).toBe('新版备注')
  })
  it('keeps different anchors on one page separate, reports history and never changes frozen material', async () => {
    const { p, a, b, data, d, block, mark, draft } = await setup()
    const s = { ...anchor, start: 25, end: 25 + anchor.quote.length }
    d.blocks[0].extraSources = [s]
    p.notes = [newNote('笔记', anchor)]
    a.evidence = { result: anchor }
    p.plans = [
      {
        id: 'plan',
        kind: '假设',
        date: '',
        done: false,
        versions: [1, 2].map((created) => ({
          created,
          text: '假设',
          sources: [{ kind: '支持', source: anchor }],
        })),
      },
    ]
    const run = { id: 'r', source: anchor, name: '实验', result: '原结果' }
    p.runs = [{ ...run, created: 0, log: '', config: '' }]
    const snapshot = {
      title: d.title,
      id: 'snapshot',
      created: 1,
      runs: [run],
      blocks: [{ ...newBlock('通过实验间接引用'), runId: 'r' }],
    }
    d.versions = [snapshot]
    p.submissions = [
      {
        id: 'submitted',
        snapshot,
        draftId: d.id,
        comments: [],
        deadline: '',
        venue: '刊会',
        status: '已投稿',
      },
    ]
    const other = newDraft('其他文稿')
    other.blocks = [structuredClone(block)]
    p.drafts.push(other)
    const before = structuredClone(p)
    const rows = versionImpact(p, a)
    expect(rows).toHaveLength(2)
    expect(rows[0].uses.map((u) => u.category)).toEqual(
      expect.arrayContaining([
        '标注',
        '笔记',
        '文献对比',
        '研究计划',
        '计划版本',
        '实验',
        '当前文稿',
        '其他文稿',
        '文稿版本',
        '送审稿',
      ]),
    )
    expect(rows[0].uses.filter((u) => u.action)).toHaveLength(2)
    expect(rows[1].uses.filter((u) => u.action)).toHaveLength(1)
    expect(versionImpact(p, b)).toEqual([])
    expect(confirmReview(p, mark, data)).toBe('')
    expect(confirmReview(p, approve(prepareReview(p, draft.request)), data)).toBe('')
    expect(d.blocks[0].extraSources?.[0]).toEqual(s)
    expect(d.versions).toEqual(before.drafts[0].versions)
    expect(other).toEqual(before.drafts[1])
    expect(p.notes).toEqual(before.notes)
    expect(p.submissions).toEqual(before.submissions)
    expect(p.plans).toEqual(before.plans)
  })
})
