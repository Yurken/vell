import { expect, it, vi } from 'vitest'
import { createProject } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { parseBibliography } from './bibliography'
import { addCandidates, previewRecords } from './records'
import { removePaper } from './removal'
import { adjacentPdfs, attachAdjacent } from './pdfMatches'

const data = parseBibliography(
  '@article{Alpha,title={Paper one},year=2026,volume=12,doi={10.1000/a}}\\n@book{Beta,title={Paper two},year=2024,doi={10.1000/b}}',
)
const files = ['alpha.PDF', 'Paper two.pdf'].map((name) => new File(['PDF'], name))
const first = 'a'.repeat(64),
  second = 'b'.repeat(64)
function preview() {
  const p = createProject('项目')
  addCandidates(p, [data[1]])
  const before = p.candidates![0]
  p.topics = [{ id: 'topic', name: '专题', entryIds: [before.id] }]
  p.comparisonIds = [before.id]
  const rows = previewRecords(p, data)
  const { matches } = adjacentPdfs(rows, [rows[0]], files)
  const chosen = matches.map((match, i) => ({ ...match, id: i ? second : first }))
  return { p, chosen, batch: { projectId: p.id, records: data }, rows }
}
it('只用用户所选文件名核对全文，忽略扩展字段中的伪造路径，不读文件内容', () => {
  const { rows } = preview()
  const read = vi.spyOn(files[0], 'arrayBuffer')
  const result = adjacentPdfs(
    rows,
    [rows[0]],
    [...files, new File(['x'], '/Users/other.pdf'), new File(['x'], 'Beta.bib')],
  )
  expect(result.count).toBe(2)
  expect(result.matches.map((m) => m.by)).toEqual(['引用键', '题名'])
  expect(read).not.toHaveBeenCalled()
  read.mockRestore()
  expect(adjacentPdfs(rows, [], files).matches.map((m) => m.file.name)).toEqual(['Paper two.pdf'])
})
it('文件重名、两条记录争同一 PDF、题名与引用键分别命中不同文件时都不预选', () => {
  const { rows } = preview()
  expect(adjacentPdfs(rows, rows, [files[0], new File(['x'], 'Ａlpha.pdf')]).matches).toHaveLength(0)
  expect(adjacentPdfs(rows, rows, [files[0], new File(['x'], 'Paper one.pdf')]).matches).toHaveLength(0)
  const competing = previewRecords({ papers: [] }, [data[0], { ...data[1], bibKey: 'alpha' }])
  expect(adjacentPdfs(competing, [competing[0]], [files[0]])).toMatchObject({ matches: [], conflicts: 1 })
})
it('明确选定的新书目与旧候选可统一配对，原筛选和主题引用保留', () => {
  const { p, batch, chosen } = preview()
  expect(attachAdjacent(p, batch, chosen)).toBe('')
  expect(p.papers.map((row) => row.id)).toEqual([first, second])
  expect(p.papers[0].bib?.fields.volume).toBe('12')
  expect(p.candidates).toEqual([])
  expect(p.comparisonIds).toEqual([second])
  expect(p.topics?.[0].entryIds).toEqual([second])
})
it('同一批中存在重复文件、来源过期、已移除及已有 PDF 时整批不改', () => {
  for (const scenario of ['duplicate', 'changed', 'removed', 'existing', 'project', 'missing']) {
    const { p, batch, chosen } = preview()
    if (scenario === 'duplicate') chosen[1].id = chosen[0].id
    if (scenario === 'changed') p.candidates![0].authors = '本次手改'
    if (scenario === 'removed' || scenario === 'existing') p.papers = [createPaper(second, 'new.pdf', 4)]
    if (scenario === 'removed') removePaper(p, second)
    if (scenario === 'project') p.id = 'next'
    if (scenario === 'missing') p.candidates = []
    const prior = structuredClone(p)
    expect(attachAdjacent(p, batch, chosen)).not.toBe('')
    expect(p).toEqual(prior)
  }
})
