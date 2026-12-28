import { describe, expect, it } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper, newNote } from '../workspace/shared'
import { parseBibliography, parseCrossref } from './bibliography'
import { duplicates, linkPapers, mergeEntries, mergePlan, unlinkPapers, versionIndex } from './merge'
import { pairPdf, screen } from './records'
import { recognize } from './recognition'
import type { Candidate } from './types'

function candidate(id: string, title = 'Study') {
  const c: Candidate = {
    id,
    title,
    authors: 'Y. Li',
    year: '2024',
    doi: '10.1234/Study',
    tags: '候选',
    abstract: '研究摘要',
  }
  return c
}
describe('刊会与离线识别', () => {
  it('从 RIS、BibTeX 和 Crossref 保留刊会名称', () => {
    expect(parseBibliography('TY  - JOUR\nTI  - Paper\nJF  - Journal A\nER  -')[0].venue).toBe('Journal A')
    expect(parseBibliography('@inproceedings{a,title={Paper},booktitle={Conference B}}')[0].venue).toBe(
      'Conference B',
    )
    const item = { title: ['Paper'], 'container-title': ['Journal <i>C</i>'] }
    expect(parseCrossref(JSON.stringify({ message: { items: [item] } }))[0].venue).toBe('Journal C')
  })
  it('结合 PDF 元数据和首页多个 DOI，保留来源与原始大小写', () => {
    const proposals = recognize(
      { Title: 'Document', Author: 'Lee', Custom: { Journal: 'Test' }, CreationDate: 'D:20231222' },
      { 'dc:title': 'Research', 'dc:creator': ['Lin', 'Wu'], 'prism:doi': '10.1234/ABC(1)' },
      'DOI: 10.1234/abc(1) \nhttps://doi.org/10.2222/Second).',
    )
    expect(proposals).toEqual([
      { key: 'title', value: 'Research', from: 'PDF 元数据' },
      { key: 'authors', value: 'Lin; Wu', from: 'PDF 元数据' },
      { key: 'venue', value: 'Test', from: 'PDF 元数据' },
      { key: 'doi', value: '10.1234/ABC(1)', from: 'PDF 元数据' },
      { key: 'doi', value: '10.2222/Second', from: '第 1 页' },
    ])
    expect(
      recognize({ Title: 'untitled', Author: 'anonymous', CreationDate: '2021' }, undefined, '10.12/notdoi'),
    ).toEqual([])
  })
})

describe('文献查重与版本', () => {
  it('核对导入结果时只更新元数据，保留既有 ID、筛选证据和主题', () => {
    const p = createProject('检索')
    const prior = candidate('project'),
      incoming = candidate('incoming', 'Revised')
    p.candidates = [prior]
    p.comparisonIds = ['project']
    p.topics = [{ id: 'topic', name: '文献', entryIds: ['project'] }]
    screen(p, 'project', { status: 'included', reason: '已核实' })
    const plan = mergePlan(incoming, prior)
    expect(mergeEntries(p, prior.id, incoming, plan)).toBe('')
    expect(p.candidates).toEqual([
      expect.objectContaining({
        id: 'project',
        title: 'Revised',
        screening: { status: 'included', reason: '已核实' },
      }),
    ])
    expect(p.topics[0].entryIds).toEqual(['project'])
    expect(p.comparisonIds).toEqual(['project'])
  })
  it('DOI 与题名年份独立匹配，冲突 DOI 不自动合并，缺年份不误报', () => {
    const a = candidate('a'),
      b = candidate('b', 'Study.'),
      c = candidate('c', 'Other')
    c.doi = 'https://doi.org/10.1234/STUDY'
    b.doi = '10.4567/conflict'
    const p = createProject('检索')
    p.candidates = [a, b, c, { ...candidate('d'), doi: '', year: '' }]
    expect(duplicates(p.candidates).map((row) => row.items.map((t) => t.id))).toEqual([
      ['a', 'c'],
      ['a', 'b'],
    ])
    const before = structuredClone(p)
    expect(mergeEntries(p, 'a', 'b', mergePlan(a, b))).toContain('DOI')
    expect(p).toEqual(before)
  })
  it('允许保留第二条候选并逐字段选择，主题与对比成员去重', () => {
    const p = createProject('检索')
    const a = candidate('a'),
      b = candidate('b', 'Revised')
    a.authors = 'Wang'
    p.candidates = [a, b]
    p.topics = [{ id: 'f', name: '文献', entryIds: ['a', 'b'] }]
    p.comparisonIds = ['a', 'b']
    const plan = mergePlan(b, a)
    plan.fields.authors = 'a'
    expect(mergeEntries(p, 'a', 'b', plan)).toBe('')
    expect(p.candidates).toEqual([expect.objectContaining({ id: 'b', title: 'Revised', authors: 'Wang' })])
    expect(p.topics[0].entryIds).toEqual(['b'])
    expect(p.comparisonIds).toEqual(['b'])
    expect(mergeEntries(p, 'a', 'b', plan)).toContain('更改')
  })
  it('PDF 保留哈希、引文和已核对证据，冲突筛选须选择并保留另一方理由', () => {
    const p = createProject('检索')
    const item = candidate('c')
    const source = { paperId: 'pdf', page: 40, quote: '原文', start: 2, end: 4 }
    const pdf = {
      ...createPaper('pdf', 'existing.pdf', 123),
      title: '旧标题',
      authors: 'Lin',
      doi: item.doi,
      tags: '原有',
      method: '实验',
      evidence: { method: source },
      checks: { method: { modified: 123, checked: true } },
    }
    p.papers = [pdf]
    p.candidates = [item]
    p.notes = [newNote('摘录', source)]
    screen(p, 'pdf', { status: 'included', reason: '直接证据' })
    screen(p, 'c', { status: 'excluded', reason: '相似条目' })
    const plan = mergePlan(item, pdf)
    expect(mergeEntries(p, 'pdf', 'c', plan)).toContain('筛选结论')
    expect(p.candidates).toHaveLength(1)
    plan.fields.authors = 'pdf'
    plan.decision = 'pdf'
    expect(mergeEntries(p, 'pdf', 'c', plan)).toBe('')
    expect(p.papers[0]).toMatchObject({
      id: 'pdf',
      title: 'Study',
      tags: '原有，候选',
      authors: 'Lin',
      screening: { reason: '直接证据' },
      screeningHistory: [{ reason: '相似条目' }],
    })
    expect(pdf.evidence.method).toBe(source)
    expect(pdf.checks.method.checked).toBe(true)
    expect(p.notes[0].source).toEqual(source)
    expect(p.candidates).toEqual([])
  })
  it('补配全文同样保留两份筛选记录和刊会', () => {
    const p = createProject('检索')
    const item = candidate('c')
    item.venue = 'Conf'
    p.candidates = [item]
    p.papers = [createPaper('pdf', 'a.pdf', 5)]
    screen(p, 'pdf', { status: 'included', reason: '项目相关' })
    screen(p, 'c', { status: 'excluded', reason: '重复记录' })
    expect(pairPdf(p, 'c', { id: 'pdf', name: 'a.pdf', size: 5 })).toBe('')
    expect(p.papers[0]).toMatchObject({
      venue: 'Conf',
      screening: { reason: '项目相关' },
      screeningHistory: [{ reason: '重复记录' }],
    })
  })
  it('不同 PDF 永远不改写页码或源文献，可双向关联或解除关联', () => {
    const p = createProject('检索')
    const a = createPaper('a', 'a.pdf', 11),
      b = createPaper('b', 'b.pdf', 222)
    a.doi = b.doi = '10.1234/abc'
    p.papers = [a, b]
    const before = structuredClone(p.papers)
    expect(mergeEntries(p, 'a', 'b', mergePlan(a, b))).toContain('PDF')
    expect(linkPapers(p, 'a', 'a')).toBe(false)
    expect(linkPapers(p, 'a', 'x')).toBe(false)
    expect(linkPapers(p, 'a', 'b')).toBe(true)
    expect(linkPapers(p, 'b', 'a')).toBe(false)
    expect(versionIndex(p).get('b')).toEqual([a])
    expect(versionIndex(p).get('a')).toEqual([b])
    unlinkPapers(p, 'b', 'a')
    expect(versionIndex(p).size).toBe(0)
    expect(p.papers).toEqual(before)
  })
})
