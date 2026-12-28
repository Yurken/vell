import { describe, it, expect } from 'vitest'
import { createProject, currentDraft } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { venueDirectory, filterVenues, reasons } from './directory'
import { dateValue, forSubmission, removeVenue, saveVenue, venueAddress } from './shared'

const date = '2026-05-06'
function fixture() {
  const project = createProject('甲')
  const paper = {
    ...createPaper('p', '方法.pdf', 12),
    doi: '10.0000/a',
    venue: 'Research Forum',
    year: '2026',
  }
  project.papers.push(paper)
  project.candidates = [
    {
      id: 'b',
      title: '另一版本',
      year: '2026',
      doi: 'https://doi.org/10.0000/A',
      authors: 'A',
      tags: '',
      abstract: '',
      venue: 'Research   Forum',
      screening: { status: 'included', reason: '方法相关' },
    },
    {
      id: 'c',
      title: '备选',
      year: '2026',
      doi: '',
      authors: 'B',
      tags: '',
      abstract: '',
      venue: '其他刊物',
    },
    {
      id: 'x',
      title: '不相关',
      year: '2026',
      doi: '',
      authors: 'C',
      tags: '',
      abstract: '',
      venue: '已排除刊物',
      screening: { status: 'excluded', reason: '不相关' },
    },
  ]
  currentDraft(project).blocks[0].source = { paperId: 'p', page: 1, quote: '原句' }
  project.submissions.push({
    id: 's',
    deadline: '2025-01-01',
    draftId: project.draftId,
    venue: '往年会议',
    status: '退稿',
    comments: [],
  })
  return project
}

describe('项目刊会目录', () => {
  it('文献、引用和手填记录按刊会名称归并，重复 DOI 不夸大证据量', () => {
    const project = fixture()
    project.venues = [
      { id: 'v', name: 'Ｒｅｓｅａｒｃｈ  Forum', kind: 'conference', followed: true, note: '专题' },
    ]
    const rows = venueDirectory(project)
    expect(rows).toHaveLength(3)
    const related = filterVenues(rows, '', 'related', 'all', date)
    expect(related.map((r) => r.venue.name)).toEqual(['Ｒｅｓｅａｒｃｈ Forum', '其他刊物'])
    expect(reasons(related[0])).toBe('项目文献 1 篇 · 现稿引用 1 篇 · 已纳入 1 篇')
    expect(filterVenues(rows, '方法 专题', 'followed', 'conference', date)).toEqual([related[0]])
    expect(filterVenues(rows, '往年', 'all', 'all', date)[0].venue.deadline).toBeUndefined()
    expect(filterVenues(rows, '', 'all', 'journal', date)).toEqual([])
    expect(venueDirectory(createProject('乙'))).toEqual([])
  })
  it('恢复旧稿时仅将引用归入冻结的刊会，保留当前书目且不使用旧投稿期限', () => {
    const project = fixture()
    currentDraft(project).frozenPapers = [{ ...project.papers[0], venue: '旧稿刊会' }]
    const related = filterVenues(venueDirectory(project), '', 'related', 'all', date)
    expect(related[0].venue.name).toBe('旧稿刊会')
    expect(related[0].cited).toBe(1)
    expect(related.find((r) => r.venue.name === 'Research Forum')?.cited).toBe(0)
    expect(related.some((r) => r.venue.name === '往年会议')).toBe(false)
  })
  it('只保存显式编辑的字段，避免同名覆盖，过期编辑和移除不能破坏已更新记录', () => {
    const project = fixture()
    const before = structuredClone(project.papers)
    const row = venueDirectory(project).find((r) => r.cited)!
    const saved = saveVenue(project, { ...row.venue, followed: true }).venue!
    expect(saved.id).not.toBe(row.venue.id)
    expect(saveVenue(project, { ...row.venue, name: 'RESEARCH　FORUM' }).error).toContain('同名')
    const previous = structuredClone(saved)
    const next = saveVenue(project, { ...saved, note: '保留' }, previous).venue!
    expect(next.id).toBe(previous.id)
    expect(saveVenue(project, previous, previous).error).toContain('更新')
    expect(removeVenue(project, previous)).toBe(false)
    expect(project.venues?.[0].note).toBe('保留')
    expect(removeVenue(project, next)).toBe(true)
    expect(project.venues).toEqual([])
    expect(project.papers).toEqual(before)
    expect(venueDirectory(project).find((r) => r.cited)?.saved).toBeUndefined()
  })
  it('只使用手填的有效日期，今日可选，过期日不带入新投稿', () => {
    const p = createProject('甲')
    const old = { id: 'a', name: '旧', deadline: '2026-05-05' }
    const now = { id: 'b', name: '今日', deadline: date }
    const later = { id: 'c', name: '后续', deadline: '2026-08-11' }
    p.venues = [later, old, now, { id: 'd', name: '不明' }]
    expect(dateValue('2024-02-29')).toBe('2024-02-29')
    expect(dateValue('2025-02-29')).toBe('')
    expect(dateValue('0000-01-01')).toBe('')
    expect(filterVenues(venueDirectory(p), '', 'all', 'deadline', date).map((r) => r.venue)).toEqual([
      now,
      later,
    ])
    expect(filterVenues(venueDirectory(p), '', 'all', 'expired', date).map((r) => r.venue)).toEqual([old])
    expect(forSubmission(now, date).deadline).toBe(date)
    expect(forSubmission(old, date).deadline).toBeUndefined()
    expect(old.deadline).toBe('2026-05-05')
    expect(saveVenue(p, { id: '', name: '无效日期', deadline: '2026-02-31' }).error).toContain('日期')
  })
  it('只保留可公开使用的 HTTPS 地址，清除未验证的导入字段', () => {
    const url = 'https://publisher.example.org/issues?year=2026#dates'
    expect(venueAddress(url)).toEqual(url)
    for (const bad of [
      'file:///tmp/paper',
      'https://example:fake@venue.example.org',
      'https://localhost',
      'http://venue.example.org',
      'javascript:alert(1)',
    ]) {
      expect(venueAddress(bad)).toBe('')
      expect(saveVenue({}, { id: '', name: '刊物', url: bad }).error).toContain('HTTPS')
      expect(forSubmission({ id: '1', name: '刊物', url: bad }, date).url).toBeUndefined()
    }
  })
})
