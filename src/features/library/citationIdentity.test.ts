import { describe, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { addSelection } from './feedScope'
import { commitPair, currentFeedRecord, pdfRef, planMatches } from './planPair'
import { addCandidates, addIndependent, citationKey, previewRecords } from './records'
import { removePaper } from './removal'
import { feedOf, followSearch, stashResults, unfollowSearch } from './savedSearches'
import type { Citation } from './types'

const weak: Citation = {
  title: '实验方法',
  authors: 'Lin',
  year: '2025',
  doi: '',
  abstract: '未核对的摘要',
  tags: '待整理',
}
const a = { ...weak, doi: '10.1234/a', abstract: '', tags: '' }
const b = { ...a, doi: '10.1234/b' }
const query = '研究'

describe('按 DOI 或唯一题名与年份核对', () => {
  it('精确 DOI 优先于标题和年份，多个命中或同名缺年份均不带入筛选结论', () => {
    const p = createProject('课题')
    const screening = { status: 'excluded' as const, reason: '旧理由' }
    const entry = { ...a, id: 'a', screening }
    p.candidates = [entry]
    expect(
      previewRecords(p, [{ ...a, title: '新版', year: '2023', doi: ' https://doi.org/10.1234/A ' }])[0],
    ).toMatchObject({ status: 'candidate', existing: entry, screening })
    expect(previewRecords(p, [{ ...weak, year: ' ２０２５ ' }])[0].existing).toBe(entry)
    expect(previewRecords(p, [b, { ...weak, year: '2024' }]).map((row) => row.status)).toEqual(['new', 'new'])
    const undated = { ...weak, year: '' }
    expect(previewRecords(p, [undated])[0]).toEqual({ item: undated, status: 'review' })
    p.papers = [{ ...createPaper('other', '实验方法.pdf', 100), doi: a.doi, year: weak.year }]
    for (const item of [a, weak]) {
      expect(previewRecords(p, [item])[0]).toEqual({ item, status: 'review' })
      expect(planMatches(p, item).map((row) => row.id)).toEqual(['other', 'a'])
    }
    expect(addIndependent(p, { ...a, doi: 'doi: 10.1234/A' })).toBeUndefined()
  })

  it('缺少有效题名和 DOI 不强行关联，明确保留时防止同一来源重复确认', () => {
    const p = createProject('课题')
    const invalid = { ...weak, title: '— …' }
    p.candidates = [{ ...invalid, id: 'invalid' }]
    expect(planMatches(p, invalid)).toEqual([])
    expect(previewRecords(p, [invalid, invalid]).map((r) => r.status)).toEqual(['incomplete', 'incomplete'])
    expect(addIndependent(p, invalid)).toBeUndefined()
    const item = {
      ...weak,
      year: '',
      id: 'external',
      screening: { status: 'excluded', reason: '不是本项目的决定' },
    }
    const id = addIndependent(p, item)
    expect(id).toBeTruthy()
    expect(id).not.toBe(item.id)
    expect(addIndependent(p, { ...item })).toBeUndefined()
    expect(p.candidates[0]).toEqual({ ...weak, year: '', id })
    expect(p.candidates).toHaveLength(2)
  })

  it('同批两份 DOI 时，弱记录不默认选中、不混入任一条摘要，顺序无关', () => {
    for (const rows of [
      [weak, a, b],
      [a, b, weak],
      [b, weak, a],
    ]) {
      const p = createProject('课题')
      const result = previewRecords(p, rows)
      expect(result.filter((r) => r.status === 'review')).toEqual([{ item: weak, status: 'review' }])
      expect(addCandidates(p, rows)).toBe(2)
      expect(p.candidates?.map((c) => c.abstract)).toEqual(['', ''])
      expect(addIndependent(p, weak)).toBeTruthy()
      expect(planMatches(p, weak)).toHaveLength(3)
      expect(addIndependent(p, weak)).toBeUndefined()
    }
  })

  it('项目已有同名的不同 DOI 时，同批的无 DOI 条目也需单独确认', () => {
    const p = createProject('课题')
    addCandidates(p, [a])
    expect(previewRecords(p, [weak, b]).map((row) => row.status)).toEqual(['review', 'new'])
    addCandidates(p, [weak, b])
    expect(p.candidates![0]).toMatchObject(b)
  })
})

describe('订阅刷新只迁移一一对应的选择', () => {
  it('一个旧标题对应两个新 DOI，旧勾选留在原条目，重新打开也不自动合并', () => {
    const p = createProject('订阅')
    const id = citationKey(weak)
    followSearch(p, query, [weak], [id])
    const feed = feedOf(p, query)!
    feed.unread = []
    stashResults(p, query, [a, b])
    expect(feed.records).toEqual([a, b, weak])
    expect(feed.unread).toEqual([a, b].map(citationKey))
    expect(feed.picked).toEqual([id])
    feed.unread = []
    stashResults(p, query, [a])
    expect(feed.records).toEqual([a, weak])
    expect(previewRecords(p, feed.records, true).map((row) => row.status)).toEqual(['new', 'review'])
    expect(addSelection(p, [weak], true, query)).toBe(0)
    expect(feed.picked).toEqual([id])
  })

  it('旧 DOI 有两个、缺年或 DOI 在本次另有精确命中时，不把旧选择转给同名项', () => {
    const renamed = { ...a, title: '修订题名' }
    for (const prior of [[a, b], [{ ...a, year: '' }], [a]]) {
      const p = createProject('订阅')
      followSearch(p, query, prior, [citationKey(a)])
      const feed = feedOf(p, query)!
      feed.unread = []
      stashResults(p, query, prior.length === 1 && prior[0] === a ? [weak, renamed] : [weak])
      expect(feed.records[0]).toEqual(weak)
      expect(feed.unread).toEqual([citationKey(weak)])
      expect(feed.picked).toEqual([citationKey(a)])
      expect(feed.records[1]).toEqual(prior.length === 1 && prior[0] === a ? renamed : prior[0])
    }
  })

  it('同 DOI 的内容变化或取消关注后，旧勾选不能入库或标记已读', () => {
    const p = createProject('课题')
    followSearch(p, query, [a, b], [citationKey(a)])
    const feed = feedOf(p, query)!
    const updated = { ...a, authors: 'Wang' }
    stashResults(p, query, [updated, b])
    const before = structuredClone(p)
    expect(addSelection(p, [a], true, query)).toBe(0)
    expect(p).toEqual(before)
    expect(addSelection(p, [updated], true, query)).toBe(1)
    expect(feed.unread).toEqual([citationKey(b)])
    unfollowSearch(p, query)
    expect(addSelection(p, [b], false, query)).toBe(0)
  })

  it('同名项缺少年份时，不能借另一条同名同年项自动迁移原勾选', () => {
    const p = createProject('课题')
    followSearch(p, query, [weak], [citationKey(weak)])
    const feed = feedOf(p, query)!
    const undated = { ...b, year: '' }
    expect(previewRecords(p, [weak, undated])[0].status).toBe('review')
    stashResults(p, query, [a, undated])
    expect(feed.picked).toEqual([citationKey(weak)])
    expect(feed.records).toEqual([a, undated, weak])
  })
})

describe('补配全文提交时重核来源', () => {
  it('选择文件期间，原来唯一的关注结果变为待核对时不直接配对', () => {
    const p = createProject('课题')
    const key = citationKey(weak)
    followSearch(p, query, [weak], [key])
    const request = {
      projectId: p.id,
      entry: { ...weak, id: 'entry' },
      incoming: weak,
      fresh: true,
      feed: { query, key },
    }
    stashResults(p, query, [a, b])
    const before = structuredClone(p)
    expect(commitPair(p, request, { id: 'pdf', name: '文件.pdf', size: 200 })).toContain('关注结果')
    expect(p).toEqual(before)
  })

  it('即使旧书目缺 DOI，也拒绝检索来源与在库或已移除文件冲突', () => {
    for (const removed of [false, true]) {
      const p = createProject('课题')
      const entry = { ...weak, id: 'entry' }
      p.candidates = [entry]
      const prior = { ...createPaper('id', '文献.pdf', 100), doi: b.doi }
      p.papers = [prior]
      if (removed) removePaper(p, prior.id)
      const before = structuredClone(p)
      const selected = pdfRef(prior, removed)
      expect(commitPair(p, { projectId: p.id, entry, incoming: a }, selected, selected)).toContain('DOI')
      expect(p).toEqual(before)
    }
  })

  it('过期、错行、重复的关注条目不提交，配对成功不覆盖原书目手改内容', () => {
    const p = createProject('课题')
    const entry = { ...weak, id: 'entry' }
    p.candidates = [entry]
    followSearch(p, query, [a, b], [a, b].map(citationKey))
    const feed = feedOf(p, query)!
    const source = { query, key: citationKey(a) }
    const request = { projectId: p.id, entry, incoming: a, feed: source }
    const file = { id: 'pdf', name: '文件.pdf', size: 200 }
    expect(currentFeedRecord(p, source, b)).toBe(false)
    expect(currentFeedRecord(p, source, { ...a, authors: '变动' })).toBe(false)
    feed.records.push(a)
    expect(currentFeedRecord(p, source, a)).toBe(false)
    feed.records.pop()
    const before = structuredClone(p)
    expect(commitPair(p, { ...request, incoming: b }, file)).toContain('关注结果')
    expect(p).toEqual(before)
    expect(commitPair(p, request, file)).toBe('')
    expect(p.papers[0]).toMatchObject(weak)
    expect(feed.picked).toEqual([citationKey(b)])
    expect(feed.unread).toEqual([citationKey(b)])
  })
})
