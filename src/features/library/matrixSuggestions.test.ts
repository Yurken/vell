import { expect, it } from 'vitest'
import { createProject, type Source, type Message } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { matrixRequest, matrixScope } from './matrixRequest'
import { applySuggestions, conflicting, excerptsFor, issue, suggestions } from './matrixSuggestions'
import { reviewProgress } from './survey'
const first = {
  paperId: 'a',
  page: 7,
  quote: '本组共有 70 人，准确率 91%。',
  start: 20,
  end: 20 + '本组共有 70 人，准确率 91%。'.length,
}
const second = { paperId: 'b', page: 4, quote: '采用人工核验。' }
const message = (answer: string, links: Source[] = [first, second]): Message => ({
  id: 'm',
  matrix: true,
  question: '提取',
  answer,
  materialSources: links,
  materialLabels: matrixRequest(links).materials.map((m) => m.label),
})
function fixture() {
  const p = createProject('本地')
  p.papers = [createPaper('a', 'A.pdf', 1), createPaper('b', 'B.pdf', 1)]
  return p
}
it('does not authorize changed questions, duplicate source IDs, or mixed page scopes', () => {
  const input = matrixRequest([first, second]),
    items = input.materials
  expect(matrixScope(input.prompt, items, false)).toBe(true)
  expect(matrixScope(input.prompt, [items[1]], false)).toBe(true)
  expect(matrixScope(input.prompt, items, true)).toBe(false)
  expect(matrixScope(input.prompt + '多问', items, false)).toBe(false)
  expect(matrixScope(input.prompt, [items[0], items[0]], false)).toBe(false)
  expect(matrixScope(input.prompt, [{ ...items[1], text: '自己写的总结' }], false)).toBe(false)
})
it('matches only uniquely supported original quotes and preserves exact offsets when available', () => {
  const msg = message(
    [
      '| 编号 | 列名 | 内容 | 原句 |',
      '|---|---|---|---|',
      '| E1 | 结果 | 91% | 准确率 91% |',
      'E2｜方法｜人工检查｜“采用人工核验。”',
      'E1｜数据集｜错误归因｜采用人工核验。',
      'E3｜方法｜跨文献｜采用人工核验。',
      'E2｜结论｜自定列｜采用人工核验。',
    ].join('\n'),
  )
  const { rows, skipped } = suggestions(msg)
  expect(rows).toHaveLength(2)
  expect(skipped).toBe(3)
  expect(rows[0].source.start).toBe(20 + first.quote.indexOf('准确率'))
  expect(rows[1].source).toEqual(second)
  const repeated = { ...second, quote: '采用人工核验。采用人工核验。' }
  expect(suggestions(message('E1｜方法｜人工检查｜采用人工核验。', [repeated])).rows).toEqual([])
  expect(suggestions({ ...msg, error: '已停止' }).rows).toEqual([])
  expect(suggestions({ ...msg, matrix: undefined }).rows).toEqual([])
})
it('rejects conflicting destinations, numbers outside evidence and stale selections without partial changes', () => {
  const p = fixture()
  const { rows } = suggestions(
    message('E1｜结果｜准确率 93%｜准确率 91%\nE2｜方法｜人工检查｜采用人工核验。'),
  )
  rows.forEach((r) => (r.selected = true))
  expect(issue(p, rows[0])).toContain('93%')
  expect(applySuggestions(p, rows)).toBe(false)
  expect(p.papers[1].method).toBe('')
  rows[0].text = '准确率 91%'
  expect(conflicting([...rows, rows[0]])).toBe(true)
  p.comparisonIds = ['a']
  expect(applySuggestions(p, rows)).toBe(false)
  p.comparisonIds = ['a', 'b']
  p.papers[1].screening = { status: 'excluded', reason: '不符合' }
  expect(applySuggestions(p, rows)).toBe(false)
  delete p.papers[1].screening
  expect(applySuggestions(p, rows)).toBe(true)
  expect(reviewProgress(p.papers).verified).toBe(0)
  expect(reviewProgress(p.papers).pending).toHaveLength(2)
  p.papers[1].method = '人工修改'
  expect(applySuggestions(p, rows)).toBe(false)
  expect(p.papers[1].method).toBe('人工修改')
})
it('includes only textual excerpts and ignores page markers, figures, foreign IDs, and duplicates', () => {
  const paper = fixture().papers[0]
  paper.annotations = [{ id: 'a1', source: first, note: '不发备注' }]
  const figure = { ...first, page: 9, rect: { x: 0, y: 0, w: 0.5, h: 0.5 } }
  expect(excerptsFor(paper, [first, second, figure, { ...first, quote: '' }])).toEqual([first])
})
