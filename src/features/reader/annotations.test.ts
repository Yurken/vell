import { describe, it, expect } from 'vitest'
import { anchorKey, areaRect, frame, pageMarks } from './annotations'

describe('原文标注', () => {
  it('反向拖动与超出边界的选区按页面归一化，缩放时从相同比例恢复', () => {
    const rect = frame({ x: 0.8, y: 1.3 }, { x: -1, y: 0.5 })
    expect(rect).toEqual({ x: 0, y: 0.5, w: 0.8, h: 0.5 })
    expect(areaRect(rect, 800, 1200)).toEqual({ left: 0, top: 600, width: 640, height: 600 })
    expect(areaRect(rect, 400, 600)).toEqual({ left: 0, top: 300, width: 320, height: 300 })
    expect(areaRect({ ...rect, w: 2 }, 500, 400)).toBeUndefined()
    expect(areaRect({ ...rect, x: NaN }, 500, 400)).toBeUndefined()
  })
  it('同一锚点只高亮一次，异页、异文献摘录不会出现，相同文字的不同位置各自保留', () => {
    const source = { paperId: 'p', page: 1, quote: 'abc', start: 0, end: 3 }
    const repeated = { ...source, start: 10, end: 13 }
    expect(anchorKey(source)).not.toBe(anchorKey(repeated))
    const marks = pageMarks(
      'p',
      1,
      [{ id: 'a', source, note: '' }],
      [source, { ...source, page: 2 }, { ...source, paperId: 'other' }, repeated],
    )
    expect(marks).toEqual([{ id: 'a', source }, { source: repeated }])
  })
  it('无文字页的两个框选可以区分，无须伪造引文', () => {
    const source = { paperId: 'p', page: 1, quote: '', rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }
    expect(anchorKey(source)).not.toBe(anchorKey({ ...source, rect: { ...source.rect, y: 0.4 } }))
  })
})
