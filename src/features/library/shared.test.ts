import { describe, expect, it } from 'vitest'
import { createPaper, newNote } from '../workspace/shared'
import { effectiveSelection, exportMatrix, filterPapers, groupExcerpts, tagsOf, updateCell } from './shared'

describe('project library', () => {
  const a = { ...createPaper('a', 'Dense.pdf', 90), tags: '检索，基线', authors: 'Chen' }
  const b = createPaper('b', 'Other.pdf', 80)
  const source = { paperId: 'a', page: 7, quote: 'Size 32' }
  it('searches a paper and its own excerpts only', () => {
    const notes = groupExcerpts([{ ...newNote('初步结果', source), title: '消融实验' }, newNote('独立笔记')])
    expect(filterPapers([a, b], notes, '检索 chen ３２ 初步')).toEqual([a])
    expect(filterPapers([a, b], notes, '消融 初步')).toEqual([a])
    expect(filterPapers([a, b], notes, '独立')).toEqual([])
    expect(filterPapers([a, b], notes, 'other 初步')).toEqual([])
    expect(tagsOf(' 综述，分析 ;英文、综述')).toEqual(['综述', '分析', '英文'])
  })
  it('limits selections to existing project entries', () => {
    expect([...effectiveSelection({ papers: [b], comparisonIds: ['a', 'b', 'b'] })]).toEqual(['b'])
  })
  it('retains per-cell provenance, guards against foreign sources and escapes Markdown', () => {
    const paper = { ...a }
    updateCell(paper, 'method', 'a | b\nc', source)
    updateCell(paper, 'result', '<test>')
    expect(paper.evidence?.method).toEqual(source)
    expect(exportMatrix([paper])).toContain('a \\| b<br>c [1]')
    expect(exportMatrix([paper])).toContain('第 7 页　Size 32')
    expect(exportMatrix([paper])).toContain('&lt;test&gt;')
    expect(() => updateCell(b, 'result', 'x', source)).toThrow('摘录与当前文献不匹配')
    updateCell(paper, 'method', '')
    expect(paper.evidence?.method).toBeUndefined()
  })
})
