import { expect, it } from 'vitest'
import { chunk, snippet } from '../assistant/projectTools'
import { keywordSearch } from './keywordSearch'
import { combine, lexical } from './ranking'
import { annotationSections, sectionRanges, sections } from './sections'

it('纯数值查询要求完整数值，保留符号、指数和百分比，也不匹配实验编号中的数字', async () => {
  for (const [query, value, others] of [
    ['0.34', '０．３４', ['0.347', '−0.34', '0.34%', '0.34e3', 'V0.34', '10.34', '0.340']],
    ['-0.34', '−0.34', ['0.34', '-0.347', '-0.34%', 'TKG-0.34']],
    ['34%', '34 \\%', ['34', '134%', '34‰', '-34%']],
    ['28', '28', ['R28', 'R28-1', 'TKG-28', '0.28', '128', '28%']],
    ['1.5e-03', '1.5E−03', ['1.5e-030', '1.5e-03%', '1.5e-3']],
  ] as const) {
    const rows = [...others, value].map((n) => ({ text: '值 ' + n + '。', record: n, title: '' }))
    const found = await keywordSearch(query, rows, () => {})
    expect(found.map((x) => x.record), query).toEqual([value])
    const passages = rows.map((x) => ({ material: { text: x.text } }))
    const rank = lexical(query, passages)
    expect(rank.words).toEqual([others.length])
    expect(rows.filter((_r, index) => rank.eligible(index)).map((r) => r.record)).toEqual([value])
  }
})

it('长表格片段不会在小数点处断句，PDF 坐标和已保存的固定标注边界不变', async () => {
  const row = 'R28 MRR=0.347'
  const text = '🌱'.repeat(168) + row + '末'.repeat(220)
  const [best] = await keywordSearch('R28 MRR', [{ record: 1, title: '', text }], () => {})
  expect(best.snippet).toContain(row)
  expect(text.slice(best.offset, best.offset + best.snippet.length)).toBe(best.snippet)
  expect(text.slice(0, sections(text)[0].end)).toContain(row)
  expect(text.slice(0, [...annotationSections(text)][0].end)).toMatch(/MRR=0\.$/)
})

it('分段、重叠段和助手分页都保持数值完整并能按偏移读回', () => {
  for (const value of ['−1.25e-03％', '１２．７５‰', '+32.7 %', '0.347', '-123456', '.016']) {
    for (const size of [360, 416, 460, 7000]) {
      for (let i = 1; i < value.length; i++) {
        const lead = '文'.repeat(size - i)
        const text = lead + value + '。' + '尾'.repeat(200)
        if (size === 7000) {
          const first = chunk(text, 0)
          const second = chunk(text, first.nextOffset!)
          expect(first.text + second.text).toBe(text)
          expect(second.text).toContain(value)
          continue
        }
        const ranges = size === 460 ? sections(text) : [...sectionRanges(text, 360, 56)]
        for (const { start, end } of ranges) {
          for (const pos of [start, end])
            expect(pos <= lead.length || pos >= lead.length + value.length, value + ' @' + pos).toBe(true)
        }
        expect(ranges.some(({ start, end }) => text.slice(start, end).includes(value))).toBe(true)
      }
    }
  }
})

it('逐字查找的上下文不能从数值中间开始或以半个数值结束', () => {
  const prefix = '开始 −0.345' + '文'.repeat(60)
  const text = prefix + '匹配项' + '文'.repeat(93) + '12.34% 结束'
  const row = snippet(text, prefix.length, prefix.length + 3)
  expect(row.snippet).not.toMatch(/^\.345|12\.$/)
  expect(row.snippet).toContain('匹配项')
  expect(text.slice(row.offset, row.offset + row.snippet.length)).toBe(row.snippet)
})

it('实验表中同一行的编号可配对，不能把不同行的编号组合成未记录的实验', async () => {
  for (const separator of ['\r\n', '；', '。', '; ']) {
    const text = ['R28 TKG-42_A MRR=0.347', 'R29 TKG-42_B MRR=0.999'].join(separator)
    const items = [{ material: { text, label: '表格' }, hit: { tab: 'notes' as const, title: '', category: '' }, id: '1' }]
    const search = (query: string) => keywordSearch(query, [{ text, record: 1, title: '' }], () => {})
    const ask = 'R28 TKG-42_B MRR'
    expect(await search(ask)).toHaveLength(0)
    const rank = lexical(ask, items)
    expect(rank.eligible(0)).toBe(false)
    expect(combine(items, rank, [{ index: 0, score: 1 }])).toEqual([])
    for (const query of ['R28 TKG-42_A', 'R29 TKG-42_B', 'R29 MRR', 'R28 R29 TKG-42_B'])
      expect(await search(query)).toHaveLength(1)
  }
  expect(await keywordSearch('R28 TKG-42_B', [{ text: 'R28\n数据集 TKG-42_B', record: 1, title: '' }], () => {})).toHaveLength(1)
})
