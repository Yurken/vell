import { expect, it } from 'vitest'
import { findAnnotations, hitIndex, hitKey, orderedHits } from './findAnnotations'
import { boundaryHit, searchablePage, type PdfAnnotation } from './shared'

function frame(id: string, y: number, page = 1): PdfAnnotation {
  return {
    id,
    note: '图中剂量 １２ µg，复核剂量 １２ µg。',
    source: { paperId: 'pdf', page, quote: '', rect: { x: 0.3, y, w: 0.1, h: 0.1 } },
  }
}

const find = (notes: PdfAnnotation[]) => findAnnotations(notes, 'pdf', 5, '剂量12 μg', 5000)

it('每条校正只停留一次，同页同词不同框各自保留，不制造 PDF 偏移', () => {
  const notes = [frame('a', 0.2), frame('b', 0.6)]
  const hits = find(notes)
  expect(hits).toHaveLength(2)
  expect(hits.map((hit) => hit.annotation.source.rect?.y)).toEqual([0.2, 0.6])
  expect(hits[0].snippet).toContain('剂量 １２ µg')
  expect(hits[0]).not.toHaveProperty('start')
  expect(hits[0].annotation.source).toEqual(notes[0].source)
  expect(hitKey(hits[0])).not.toBe(hitKey(hits[1]))
  expect(findAnnotations(notes, 'pdf', 5, '剂量', 1)).toEqual([hits[0]])
})

it('不重复查找原句、题注或原句副本，批注和整页备注保留各自原有锚点', () => {
  const word = { paperId: 'pdf', page: 1, quote: '剂量 12 μg', start: 10, end: 18 }
  const caption = { ...frame('figure', 0.2), note: '', source: { ...frame('f', 0.2).source, ...word } }
  const copy = { id: 'copy', source: word, note: '剂量 １２ µg' }
  const text = { id: 'text', source: word, note: '校正剂量 １２ µg，需复测。' }
  const page = { id: 'page', source: { paperId: 'pdf', page: 4, quote: '' }, note: '剂量12µg' }
  const matches = find([copy, caption, text, page])
  expect(matches.map((hit) => hit.annotation)).toEqual([text, page])
  expect(matches[1].annotation.source).not.toHaveProperty('start')
  expect(findAnnotations(undefined, 'pdf', 5, '剂量', 2)).toEqual([])
  expect(findAnnotations([text], 'pdf', 5, ' ', 2)).toEqual([])
})

it('忽略异文献、越界页、无效区域与歧义标注，不向错误记录开放编辑', () => {
  const alien = frame('other', 0.3)
  alien.source.paperId = 'other'
  const valid = frame('yes', 0.8)
  const marks = [alien, frame('x', 0.1), frame('x', 0.6), frame('y', 0.96), frame('z', 0.1, 6), valid]
  expect(find(marks).map((hit) => hit.annotation)).toEqual([valid])
})

it('从当前页排序并保留跨页原文；修改、删除及撤销后根据标注标识重定位', () => {
  const cross = boundaryHit(searchablePage('样本', 4), searchablePage('大小', 5), '样本大小')!
  const hits = find([frame('a', 0.1), frame('b', 0.2, 4), frame('c', 0.3, 5)])
  const [a, b, c] = hits
  expect(orderedHits([cross], hits, 4, 5, 1)).toEqual([cross, b])
  const merged = orderedHits([cross], hits, 4, 5, 5)
  expect(merged).toEqual([cross, b, c, a])
  const cursor = { key: hitKey(c), index: 2 }
  expect(hitIndex(merged, cursor)).toBe(2)
  expect(hitIndex([b, c, a], cursor)).toBe(1)
  expect(hitIndex([cross, b, a], cursor)).toBe(2)
  expect(hitIndex([b], cursor)).toBe(0)
  expect(hitIndex([], cursor)).toBe(0)
})
