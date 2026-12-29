import { describe, expect, it } from 'vitest'
import { createProject, currentDraft, paperTab, type Submission } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { venueDirectory } from './directory'
import { forgetVenue, priorVisit, rememberVenue, venueHit, type DirectoryVisit } from './venueHandoff'

function fixture() {
  const p = createProject('测试')
  const paper = { ...createPaper('pdf1', 'a.pdf', 101), venue: 'Forum', doi: '10.0000/test' }
  p.papers.push(
    paper,
    { ...paper, id: 'pdf2', fileName: 'D:\\文献\\b.pdf' },
    { ...paper, id: 'pdf3', screening: { status: 'excluded', reason: '版本' } },
  )
  p.candidates = [{ ...paper, id: 'meta', venue: '书目期刊', abstract: '' }]
  currentDraft(p).blocks[0].source = { paperId: paper.id, page: 1, quote: '原文' }
  return p
}

describe('从刊会依据回看项目记录', () => {
  it('按 DOI 计一篇，多个实际副本按各自 ID 打开，排除项和单纯书目没有 PDF 目标', () => {
    const p = fixture()
    const rows = venueDirectory(p)
    const forum = rows.find((row) => row.key === 'forum')!
    const meta = rows.find((row) => row.key === '书目期刊')!
    expect(forum.works).toHaveLength(1)
    expect(forum.works[0].papers).toEqual([
      { id: 'pdf1', name: 'a.pdf' },
      { id: 'pdf2', name: 'b.pdf' },
    ])
    const target = { kind: 'paper', venue: forum.key, id: 'pdf2' } as const
    expect(venueHit(p, target, forum)).toEqual({ tab: paperTab('pdf2'), title: 'a', category: '文献' })
    expect(venueHit(p, { ...target, id: 'pdf3' }, forum)).toBeUndefined()
    expect(meta.works[0].papers).toEqual([])
    expect(venueHit(p, { ...target, venue: meta.key }, meta)).toBeUndefined()
    expect(venueHit(p, { ...target, venue: meta.key, id: 'meta' }, meta)).toBeUndefined()
    p.papers.splice(1, 1)
    expect(venueHit(p, target, forum)).toBeUndefined()
    expect(venueHit(createProject('新项目'), target, forum)).toBeUndefined()
  })

  it('旧稿按其冻结刊会关联原 PDF，移除后不跳向其他同 DOI 文件', () => {
    const p = fixture()
    currentDraft(p).frozenPapers = [{ ...p.papers[0], venue: '旧刊' }]
    const row = () => venueDirectory(p).find((r) => r.key === '旧刊')!
    const target = { kind: 'paper', venue: '旧刊', id: 'pdf1' } as const
    expect(venueHit(p, target, row())?.tab).toBe(paperTab('pdf1'))
    p.papers.shift()
    expect(row().works[0].papers).toEqual([])
    expect(venueHit(p, target, row())).toBeUndefined()
  })

  it('同刊同题的历史投稿定位具体轮次，转投与已删除记录不能代替原轮次', () => {
    const p = fixture()
    const entry: Submission = {
      id: 'first',
      draftId: p.draftId,
      venue: 'Study A',
      status: '返修',
      comments: [],
      deadline: '',
    }
    p.submissions = [
      { ...entry, id: 'second', previousId: entry.id, round: 2 },
      { ...entry, id: 'transfer', previousId: 'second', venue: 'Study B', round: 1 },
      entry,
    ]
    const row = venueDirectory(p).find((r) => r.key === 'study a')!
    expect(row.history.map((h) => h.id)).toEqual(['second', 'first'])
    const target = { venue: row.key, kind: 'submission', id: 'first' } as const
    expect(venueHit(p, target, row)).toEqual({
      tab: 'submission',
      title: 'Study A',
      category: '投稿',
      review: { submissionId: 'first' },
    })
    expect(venueHit(p, { ...target, id: 'transfer' }, row)).toBeUndefined()
    entry.venue = '新刊'
    expect(venueHit(p, target, row)).toBeUndefined()
    p.submissions.pop()
    expect(venueHit(p, target, row)).toBeUndefined()
  })

  it('按项目和入口单独续接，新的检索词优先，主动关闭清除状态', () => {
    const visit: DirectoryVisit = {
      initialQuery: '工学',
      query: '控制',
      view: 'followed',
      scope: 'conference',
      picks: ['a', 'b'],
      compare: true,
      target: { venue: 'b', kind: 'submission', id: 's' },
    }
    rememberVenue('项目甲', 'tool', visit)
    expect(priorVisit('项目甲', 'tool', '')).toEqual(visit)
    expect(priorVisit('项目甲', 'tool', ' 工学 ')).toEqual(visit)
    expect(priorVisit('项目甲', 'tool', '学术会议')).toBeUndefined()
    expect(priorVisit('项目甲', 'submission', '')).toBeUndefined()
    expect(priorVisit('项目乙', 'tool', '')).toBeUndefined()
    forgetVenue('项目甲', 'tool')
    expect(priorVisit('项目甲', 'tool', '')).toBeUndefined()
  })
})
