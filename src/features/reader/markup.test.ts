import { describe, expect, it } from 'vitest'
import { colorOf, groupAnnotations, paintText, styleOf } from './markup'
import { pageMarks } from './annotations'
import type { PdfAnnotation } from './shared'

const source = { paperId: 'x', page: 2, quote: '本页内容', start: 1, end: 5 }
const entry: PdfAnnotation = { id: 'old', source, note: '附注' }
const area = {
  ...entry,
  source: { paperId: 'x', page: 4, quote: '', rect: { x: 0.2, y: 0.1, w: 0.3, h: 0.5 } },
}
const whole = { ...entry, source: { paperId: 'x', page: 1, quote: '' } }

describe('标注样式与备注定位', () => {
  it('旧项目沿用文字高亮与框选样式，忽略不匹配的样式字段', () => {
    expect(styleOf(entry)).toBe('highlight')
    expect(colorOf(entry)).toBe('amber')
    expect(styleOf(area)).toBe('area')
    expect(colorOf(area)).toBe('blue')
    expect(styleOf({ ...entry, kind: 'rectangle' })).toBe('highlight')
    expect(styleOf({ ...area, kind: 'underline' })).toBe('area')
    expect(styleOf({ ...area, kind: 'ellipse' })).toBe('ellipse')
    expect(styleOf(whole)).toBe('page')
  })
  it('多页一次设色，重复标注保留 ID 和手写备注，原数组可撤销', () => {
    const first = [entry]
    const second = { ...source, page: 3 }
    const after = paintText(first, [source, second, source], 'underline', 'green')
    expect(after).toHaveLength(2)
    expect(after[0]).toEqual({ ...entry, kind: 'underline', color: 'green' })
    expect(after[1].source).toBe(second)
    expect(after[1].id).not.toBe(entry.id)
    expect(pageMarks('x', 2, after, [source])).toEqual([{ source, id: 'old' }])
    expect(first).toHaveLength(1)
    expect(first[0].kind).toBeUndefined()
    const final = paintText(after, [source], 'strike', 'blue')
    expect(final[1]).toBe(after[1])
    expect(final[0]).toEqual({ ...entry, kind: 'strike', color: 'blue' })
  })
  it('仅有页码或形状的备注无伪造正文，可按当前页筛选和排序', () => {
    const existing = [area, entry, whole]
    expect(paintText(existing, [whole.source, area.source], 'highlight', 'amber')).toEqual(existing)
    expect(groupAnnotations(existing, 2, true)).toEqual([[2, [entry]]])
    expect(groupAnnotations(existing, 3, true)).toEqual([])
    expect(groupAnnotations(existing, 2, false)).toEqual([
      [1, [whole]],
      [2, [entry]],
      [4, [area]],
    ])
    expect(existing).toEqual([area, entry, whole])
  })
})

it('从旧笔记迁移的行内坐标按文字标注展示，普通框选仍保持区域样式', () => {
  const textRegion = { ...area, source: { ...area.source, textRegion: true, quote: '一行文字' } }
  expect(styleOf(textRegion)).toBe('highlight')
  expect(styleOf({ ...textRegion, kind: 'strike' })).toBe('strike')
  expect(styleOf({ ...textRegion, kind: 'underline' })).toBe('underline')
  expect(colorOf(textRegion)).toBe('amber')
  expect(styleOf({ ...area, kind: 'underline' })).toBe('area')
})
