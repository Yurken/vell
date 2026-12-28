import { describe, expect, it } from 'vitest'
import { findMatches, indexPage, locateSource, sourceAt } from './shared'

describe('PDF text offsets', () => {
  it('matches PDF.js run numbering while keeping line endings in the page text', () => {
    const { text, runs } = indexPage([
      { type: 'beginMarkedContent' },
      { str: 'A ', hasEOL: false },
      { str: 'sample', hasEOL: true },
      { str: '', hasEOL: true },
      { str: '结果', hasEOL: false },
    ])
    expect(text).toBe('A sample\n\n结果')
    expect(runs).toEqual([
      { index: 0, start: 0, end: 2 },
      { index: 1, start: 2, end: 8 },
      { index: 3, start: 10, end: 12 },
    ])
  })

  it('retains original glyph offsets through Unicode composition, case and spacing', () => {
    const text = '𝕆ﬃce\n ＰＤＦ 研究'
    const [range] = findMatches(text, 'Office PDF研')
    expect(text.slice(range.start, range.end)).toBe('𝕆ﬃce\n ＰＤＦ 研')
    expect(findMatches('甲 乙\n丙', '甲乙丙')).toEqual([{ start: 0, end: 5 }])
    expect(findMatches(' ', ' ')).toEqual([])
  })

  it('limits repeated matches and ignores empty excerpts', () => {
    expect(findMatches('a'.repeat(10000), 'a', 2)).toHaveLength(2)
    expect(sourceAt('paper', 1, ' \n ', { start: 0, end: 3 })).toBeNull()
  })

  it('selects the intended occurrence even if the quote appears twice on page 7', () => {
    const text = 'sample size\n  sample\nsize  '
    const source = sourceAt('paper', 7, text, { start: 12, end: text.length })!
    expect(source).toEqual({ paperId: 'paper', page: 7, quote: 'sample size', start: 14, end: 25 })
    expect(locateSource(text, source)).toEqual({ span: { start: 14, end: 25 } })
    expect(locateSource(text, { ...source, start: 5 })).toHaveProperty('error')
    expect(locateSource('different text', source)).toHaveProperty('error')
    expect(locateSource('  sample size', source)).toEqual({ span: { start: 2, end: 13 } })
  })
})
