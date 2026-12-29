import { describe, expect, it } from 'vitest'
import { createProject, type Project } from '../../shared/model'
import { activePlanTarget, type EvidenceTarget } from '../research/planEvidence'
import { createPaper } from '../workspace/shared'
import { availablePdfs, commitPair, pdfRef, planMatches, type PairRequest } from './planPair'
import { citationKey } from './records'
import { removePaper } from './removal'
import { feedOf, followSearch } from './savedSearches'
import type { Candidate } from './types'

const book: Candidate = {
  id: 'book',
  title: '实验方法',
  doi: '10.1000/ref',
  authors: 'Lee',
  year: '2025',
  abstract: '项目摘要',
  tags: '原始',
}
const file = { id: 'pdf', name: '来源.pdf', size: 1200 }
function setup(fresh = false) {
  const p = createProject('课题')
  p.view = 'papers'
  p.planId = 'first'
  const version = { created: 1, text: '研究假设', sources: [] }
  p.plans = ['first', 'other'].map((id) => ({
    id,
    kind: '假设',
    date: '',
    done: false,
    versions: [structuredClone(version)],
  }))
  const target: EvidenceTarget = { projectId: p.id, planId: 'first', version }
  const request: PairRequest = { projectId: p.id, entry: structuredClone(book), fresh, target }
  if (!fresh) p.candidates = [structuredClone(book)]
  return { p, request, target }
}

describe('从计划查找文献并补配全文', () => {
  it('同名时保留所有可选记录，按 DOI 精确匹配，不自动选中回收站中的同名条目', () => {
    const { p } = setup()
    const a = { ...createPaper('a', '实验方法.pdf', 100), doi: '10.1000/other', year: '2025' }
    const b = { ...createPaper('b', '实验方法.pdf', 101), doi: 'https://doi.org/10.1000/REF', year: '2025' }
    p.papers = [a, b]
    expect(planMatches(p, book).map((f) => f.id)).toEqual(['b', 'book'])
    expect(planMatches(p, { ...book, doi: '' }).map((f) => f.id)).toEqual(['a', 'b', 'book'])
    expect(planMatches(p, { ...book, doi: '', year: '2024' })).toEqual([])
    removePaper(p, b.id)
    expect(planMatches(p, book).map((f) => f.id)).toEqual(['book'])
  })

  it('从一条新结果写入单份 PDF，只标记这条已读，不新建计划或未配对书目', () => {
    const { p, request } = setup(true)
    const other = { ...book, id: 'next', title: '另一条', doi: '10.1000/next' }
    const keys = [book, other].map(citationKey)
    followSearch(p, '课题', [book, other], keys)
    const feed = feedOf(p, '课题')!
    feed.unread = keys
    request.feed = { query: feed.query, key: keys[0] }
    const plans = structuredClone(p.plans)
    expect(commitPair(p, request, file)).toBe('')
    expect(p.papers).toHaveLength(1)
    expect(p.papers[0]).toMatchObject({
      id: 'pdf',
      title: book.title,
      doi: book.doi,
      abstract: book.abstract,
    })
    expect(p.candidates).toEqual([])
    expect(p.plans).toEqual(plans)
    expect(feed.unread).toEqual([keys[1]])
    expect(feed.picked).toEqual([keys[1]])
    expect(commitPair(p, request, { ...file, id: 'new' })).toContain('存在')
    expect(p.papers).toHaveLength(1)
  })

  it('从项目书目补充已有 PDF 时保留人工字段、筛选、摘录、主题和对比选择', () => {
    const { p, request } = setup()
    const saved = {
      ...createPaper(file.id, file.name, file.size),
      title: '人工题名',
      authors: 'Wang',
      method: '已核对方法',
    }
    p.papers = [saved]
    p.notes = [
      { id: 'n', modified: 1, text: '已有笔记', source: { paperId: file.id, page: 2, quote: '原文' } },
    ]
    p.comparisonIds = ['book']
    p.topics = [{ id: 'topic', name: '方向', entryIds: ['book'] }]
    const screening = { status: 'included' as const, reason: '满足标准' }
    p.candidates![0].screening = screening
    request.entry.screening = screening
    const ref = pdfRef(saved)
    expect(commitPair(p, request, ref, ref)).toBe('')
    expect(p.papers).toHaveLength(1)
    expect(saved).toMatchObject({
      title: '人工题名',
      authors: 'Wang',
      method: '已核对方法',
      abstract: book.abstract,
      screening,
    })
    expect(p.notes[0].source?.paperId).toBe(file.id)
    expect(p.topics[0].entryIds).toEqual([file.id])
    expect(p.comparisonIds).toEqual([file.id])
  })

  it('选择后移除原文件或重复导入相同文件，必须再次显式确认才可恢复', () => {
    const { p, request } = setup()
    const prior = createPaper(file.id, file.name, file.size)
    p.papers = [prior]
    const selected = pdfRef(prior)
    removePaper(p, prior.id)
    const before = structuredClone(p)
    expect(commitPair(p, request, file, selected)).toContain('变更')
    expect(commitPair(p, request, file)).toContain('相同')
    expect(p).toEqual(before)
    const [removed] = availablePdfs(p)
    expect(removed.removed).toBe(true)
    expect(commitPair(p, request, removed, removed)).toBe('')
    expect(p.removedPapers).toEqual([])
    expect(p.papers[0].id).toBe(file.id)
  })

  it('选择同一文件的在库和已移除副本时拒绝有歧义的引用', () => {
    const { p, request } = setup()
    const prior = createPaper(file.id, file.name, file.size)
    p.papers = [prior]
    removePaper(p, prior.id)
    p.papers = [structuredClone(prior)]
    const before = structuredClone(p)
    expect(commitPair(p, request, file, pdfRef(prior))).toContain('多条')
    expect(p).toEqual(before)
  })

  it('新发现结果与待恢复文件 DOI 冲突时，不恢复、不写候选、不改动其他文献', () => {
    const { p, request } = setup(true)
    const prior = { ...createPaper(file.id, file.name, file.size), doi: '10.1000/conflict' }
    p.papers = [prior]
    removePaper(p, prior.id)
    const before = structuredClone(p)
    expect(commitPair(p, request, file, pdfRef(prior, true))).toContain('DOI')
    expect(p).toEqual(before)
  })

  it('异步选择期间项目、计划、版本、书目或页面变化时不写入', () => {
    const changes: ((p: Project) => void)[] = [
      (p) => {
        p.id = 'other'
      },
      (p) => {
        p.planId = 'other'
      },
      (p) => {
        p.plans = []
      },
      (p) => {
        p.plans![0].versions[0].text = '修订'
      },
      (p) => {
        p.plans![0].versions[0].created = 2
      },
      (p) => {
        p.candidates![0].title = '手动修改'
      },
      (p) => {
        p.candidates!.push(structuredClone(book))
      },
      (p) => {
        p.candidates = []
      },
      (p) => {
        p.view = 'home'
      },
    ]
    for (const change of changes) {
      const { p, request } = setup()
      change(p)
      const before = structuredClone(p)
      expect(commitPair(p, request, file)).not.toBe('')
      expect(p).toEqual(before)
    }
  })

  it('默认首条计划可接续，切到另一计划后即使文字相同也不能沿用', () => {
    const { p, target } = setup()
    delete p.planId
    expect(activePlanTarget(p, target)).toBe(true)
    p.planId = 'other'
    expect(activePlanTarget(p, target)).toBe(false)
  })
})
