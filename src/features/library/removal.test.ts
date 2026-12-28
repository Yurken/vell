import { describe, it, expect } from 'vitest'
import { createProject, currentDraft, paperTab, type Snapshot } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { removePaper, restorePaper, paperImpact } from './removal'
import { versionIndex } from './merge'
import { pairPdf } from './records'
import { updateCell } from './shared'

function setup() {
  const p = createProject('课题')
  const a = createPaper('a', 'a.pdf', 90)
  const b = createPaper('b', 'b.pdf', 100)
  const s = { paperId: 'b', page: 3, quote: '结果', start: 11, end: 13 }
  b.title = '人工修订题名'
  b.page = 4
  b.venue = '会议'
  b.doi = '10.101/test'
  b.annotations = [{ id: 'anno', source: s, note: '保留标注', kind: 'underline', color: 'blue' }]
  updateCell(b, 'method', '原方法', s)
  updateCell(b, 'method', '新方法', s, true)
  p.papers = [a, b]
  p.paperVersions = [{ a: a.id, b: b.id }]
  p.topics = [
    { id: 'root', name: '原主题', entryIds: ['a', 'b'] },
    { id: 'second', name: '第二主题', entryIds: ['b'] },
  ]
  p.comparisonIds = ['a', 'b']
  return { p, a, b, s }
}

describe('项目文献移除与恢复', () => {
  it('保留文献原件及伴随数据，只移除本项目的归类和活跃选择，恢复不复建已删除的主题', () => {
    const { p, b } = setup()
    const copy = structuredClone(b)
    const other = structuredClone(p)
    expect(removePaper(p, 'b', 321)).toBe(true)
    expect(removePaper(p, 'b', 325)).toBe(false)
    expect(p.papers.map((f) => f.id)).toEqual(['a'])
    expect(p.removedPapers).toEqual([
      { paper: copy, position: 1, topicIds: ['root', 'second'], compared: true, removed: 321 },
    ])
    expect(p.topics![0].entryIds).toEqual(['a'])
    expect(p.comparisonIds).toEqual(['a'])
    expect(versionIndex(p).size).toBe(0)
    expect(other.papers[1]).toEqual(copy)
    p.topics!.pop()
    expect(restorePaper(p, 'b')).toEqual(copy)
    expect(restorePaper(p, 'b')).toBe(p.papers[1])
    expect(restorePaper(p, 'missing')).toBeUndefined()
    expect(p.papers).toHaveLength(2)
    expect(p.topics).toHaveLength(1)
    expect(p.topics![0].entryIds).toEqual(['a', 'b'])
    expect(p.comparisonIds).toEqual(['a', 'b'])
    expect(p.removedPapers).toEqual([])
    expect(versionIndex(p).get('a')![0].id).toBe('b')
  })
  it('清理打开页签、回退历史和分屏时不删其他页签与草稿', () => {
    const { p, b, s } = setup()
    const tab = paperTab(b.id)
    p.tabs = [tab, 'write']
    p.view = tab
    p.recent = [tab, 'home']
    p.pinned = [tab, 'write']
    p.scrolls[tab] = 55
    p.focus = s
    p.peek = { paperId: 'b', page: 3, zoom: 100, scroll: 0, focus: s }
    p.lastSplit = p.peek
    p.split = p.peek
    p.history = {
      back: [
        { tab, focus: s },
        { tab: 'write', split: p.split, returnTo: tab },
      ],
      forward: [{ tab: paperTab('a') }],
    }
    removePaper(p, 'b')
    expect(p.tabs).toEqual(['write', 'papers'])
    expect(p.view).toBe('papers')
    expect(p.recent).toEqual(['home'])
    expect(p.pinned).toEqual(['write'])
    expect([p.scrolls[tab], p.focus, p.peek, p.split, p.lastSplit].every((v) => v === undefined)).toBe(true)
    expect(p.history).toEqual({ back: [{ tab: 'write' }], forward: [{ tab: 'pdf:a' }] })
    expect(restorePaper(p, 'b')?.page).toBe(4)
    expect(p.view).toBe('papers')
  })
  it('核对笔记、稿件、历史版本、计划、实验和冻结送审的引用，永不改写历史', () => {
    const { p, s } = setup()
    const n = newNote('# 方法摘要', s)
    p.notes.push(n)
    p.deletedNotes = [{ note: newNote('# 已删摘录', s), position: 1, deleted: 9 }]
    p.runs.push({ id: 'r1', name: '实验一', config: '', result: '8', log: '', created: 1, source: s })
    const draft = currentDraft(p)
    draft.blocks = [
      { id: 'a', text: '笔记', source: s, noteId: n.id },
      { id: 'b', text: '对照', runIds: ['r1'] },
      { id: 'c', text: '无关' },
    ]
    const frozen: Snapshot = {
      id: 's1',
      title: '旧稿',
      blocks: [{ id: 'b', text: '对照', runId: 'r1' }],
      runs: [{ id: 'r1', name: '旧实验', source: s, result: '原始结果' }],
      created: 30,
    }
    draft.versions.push(structuredClone(frozen))
    p.submissions = [
      {
        id: 'sub',
        venue: 'Test',
        status: '已投稿',
        draftId: draft.id,
        snapshot: frozen,
        deadline: '',
        comments: [],
      },
    ]
    p.plans = [
      {
        id: 'plan',
        kind: '假设',
        done: false,
        date: '',
        versions: [{ text: '研究假设', sources: [{ source: s, kind: '支持' }], created: 40 }],
      },
    ]
    p.messages = [{ id: 'm', question: '核对假设', answer: '', materialSources: [s] }]
    const before = structuredClone(p)
    const impact = Object.fromEntries(paperImpact(p, 'b').map((row) => [row.label, row.items]))
    expect(impact.文稿).toEqual(['未命名文稿 · 第 1、2 段'])
    expect(impact.送审稿).toEqual(['Test · 第 1 段'])
    for (const name of ['笔记', '已删除笔记', '文稿版本', '研究计划', '实验', '对话'])
      expect(impact[name]).toHaveLength(1)
    removePaper(p, 'b')
    expect(p.submissions).toEqual(before.submissions)
    expect(p.drafts).toEqual(before.drafts)
    expect(p.notes).toEqual(before.notes)
    expect(p.runs).toEqual(before.runs)
    expect(p.plans).toEqual(before.plans)
    p.runs[0].source = undefined
    expect(paperImpact(p, 'b').find((v) => v.label === '送审稿')?.items).toEqual(impact.送审稿)
  })
  it('候选补配已移除 PDF 先核对 DOI，冲突时不恢复，通过后沿用原字段和标注', () => {
    const { p, b } = setup()
    removePaper(p, b.id)
    const file = { id: b.id, name: 'new.pdf', size: b.size }
    const item = {
      id: 'candidate',
      title: '新题名',
      authors: 'Lin',
      tags: '新标签',
      abstract: '补充',
      year: '2022',
      doi: '10.101/other',
    }
    p.candidates = [item]
    p.comparisonIds = ['candidate']
    expect(pairPdf(p, item.id, file)).toContain('DOI')
    expect(p.removedPapers).toHaveLength(1)
    expect(p.papers).toHaveLength(1)
    item.doi = b.doi
    expect(pairPdf(p, item.id, file)).toBe('')
    expect(p.papers).toHaveLength(2)
    expect(p.papers[1]).toMatchObject({
      title: '人工修订题名',
      authors: 'Lin',
      fileName: 'b.pdf',
      page: 4,
      method: '新方法',
    })
    expect(p.papers[1].annotations![0].note).toBe('保留标注')
    expect(p.comparisonIds).toEqual(['b'])
    expect(p.removedPapers).toHaveLength(0)
    expect(p.candidates).toHaveLength(0)
  })
})
