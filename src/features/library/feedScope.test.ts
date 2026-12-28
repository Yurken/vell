import { describe, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { feedOf, followSearch, stashResults, failedSearch, savedTerm, unfollowSearch } from './savedSearches'
import { addSelection, inScope, markRead, resultAccess } from './feedScope'
import { citationKey, previewRecords, screen } from './records'
import { exportMatrix, updateCell } from './shared'
import { findings, reviewProgress } from './survey'
import type { Citation } from './types'

const record = (name: string): Citation => ({
  title: name,
  doi: '10.0000/' + name,
  year: '2026',
  authors: 'Lin',
  tags: '',
  abstract: '',
})
const a = { ...record('A'), abstract: '摘要 A' }
const b = record('B')
const c = record('C')
const key = citationKey

describe('按项目继续关注', () => {
  it('只保留关注的有效检索，切换项目和取消关注不移除已导入的条目', () => {
    const p = createProject('一')
    const other = createProject('二')
    stashResults(p, 'A', [a])
    expect(p.discoveryFeeds).toBeUndefined()
    followSearch(p, 'Ａ', [a, b])
    expect(feedOf(p, 'a')?.unread).toEqual([key(a), key(b)])
    expect(feedOf(other, 'a')).toBeUndefined()
    addSelection(p, [a], false, 'a')
    expect(feedOf(p, 'a')?.unread).toEqual([key(b)])
    unfollowSearch(p, 'a')
    stashResults(p, 'a', [c])
    expect(p.activeSearch).toBeUndefined()
    expect(p.discoveryFeeds).toEqual([])
    expect(p.candidates?.map((r) => r.title)).toEqual(['A'])
  })
  it('仅更新当前主题，失败与空结果均保留未读和已勾选项，已读旧文献返回不重新提醒', () => {
    const p = createProject('一')
    followSearch(p, '一', [a, b, c])
    followSearch(p, '二', [a])
    const feed = feedOf(p, '一')!
    markRead(feed, [key(a), key(c)])
    feed.picked = [key(c)]
    feed.scope = 'metadata'
    const snapshot = structuredClone(feed)
    const last = savedTerm(p, '一')?.checked
    failedSearch(p, '一')
    expect(feed).toEqual({ ...snapshot, failed: true })
    expect(savedTerm(p, '一')?.checked).toBe(last)
    stashResults(p, '一', [])
    expect(feed.records.map((item) => item.title)).toEqual(['B', 'C'])
    expect(feed.failed).toBeUndefined()
    stashResults(p, '一', [a, b, { ...a, title: '重复' }])
    expect(feed.unread).toEqual([key(b)])
    expect(feed.records).toHaveLength(3)
    expect(feed.picked).toEqual([key(c)])
    expect(feed.scope).toBe('metadata')
    expect(feedOf(p, '二')?.unread).toEqual([key(a)])
  })
  it('为同篇论文补齐 DOI 后仍保留摘要、已读状态与原勾选，不误判为新条目', () => {
    const p = createProject('一')
    followSearch(p, '一', [{ ...a, doi: '' }])
    const feed = feedOf(p, '一')!
    feed.picked = [...feed.unread]
    markRead(feed, feed.unread)
    const known = stashResults(p, '一', [{ ...a, abstract: '' }])
    expect(known?.has(key(a))).toBe(true)
    expect(feed.unread).toEqual([])
    expect(feed.picked).toEqual([key(a)])
    expect(feed.records).toMatchObject([a])
  })
  it('历史指纹兼容旧项目，不把回归条目误标成未读', () => {
    const p = createProject('一')
    p.savedSearches = [{ query: '旧', seen: [key(a)], checked: 1 }]
    stashResults(p, '旧', [a, b])
    expect(feedOf(p, '旧')?.unread).toEqual([key(b)])
  })
})

describe('发现与对比衔接', () => {
  it('依照本项目实际材料与检索结果分层，排除项与全文都不重复加入', () => {
    const p = createProject('一')
    p.papers = [{ ...createPaper('a', 'A.pdf', 1), doi: a.doi }]
    addSelection(p, [{ ...b, abstract: '项目摘要' }], false)
    screen(p, p.candidates![0].id, { status: 'excluded', reason: '范围不符' })
    const rows = previewRecords(p, [a, b, c])
    expect(rows.map(resultAccess)).toEqual(['full', 'abstract', 'metadata'])
    expect(rows.filter((r) => inScope(r, 'unread', new Set([key(a)])))).toEqual([rows[0]])
    expect(rows.filter((r) => inScope(r, 'new', new Set()))).toEqual([rows[2]])
    expect(addSelection(p, [a, b], true)).toBe(0)
    expect(p.candidates?.[0].screening?.reason).toBe('范围不符')
  })
  it('加入并对比沿用原有范围，筛选和已经核对的单元格都不被清空', () => {
    const p = createProject('一')
    const paper = createPaper('x', 'X.pdf', 1)
    updateCell(paper, 'result', '结论', { paperId: 'x', quote: '原文', page: 8 }, true)
    updateCell(paper, 'method', '需查证')
    p.papers = [paper]
    p.comparisonIds = [paper.id]
    p.filter = '待完成的任务'
    p.libraryFilter = 'full'
    expect(addSelection(p, [a, b], true)).toBe(2)
    expect(p.comparisonIds).toEqual(['x', ...p.candidates!.map((r) => r.id)])
    expect(p.filter).toBe('待完成的任务')
    expect(p.libraryFilter).toBe('full')
    const items = [...p.papers, ...p.candidates!]
    expect(reviewProgress(items)).toMatchObject({
      full: 1,
      abstract: 1,
      metadata: 1,
      verified: 1,
      pending: [{ paper, field: 'method' }],
    })
    expect(findings(p)).toEqual([])
    const markdown = exportMatrix(items)
    expect(markdown).toContain('需查证（待核对）')
    expect(markdown).toContain('结论 [1]')
    expect(markdown).toContain('仅摘要')
    expect(markdown).toContain('仅书目')
    expect(markdown).not.toContain(a.abstract)
  })
})
