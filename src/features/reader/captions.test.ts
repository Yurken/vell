import { describe, expect, it } from 'vitest'
import {
  annotationText,
  attachCaption,
  captionsOnPage,
  hasCaption,
  indexedCaptions,
  looksLikeCaption,
  removeCaption,
  selectedText,
} from './captions'
import { pageMarks } from './annotations'

const region = { paperId: 'p', page: 2, quote: '', rect: { x: 0.1, y: 0.1, w: 0.4, h: 0.3 } }
const fig = 'Figure 1. Diagram of components'
const text = '  ' + fig + ' \nBoth groups use the same parameters.\n表 2：实验指标\n' + fig
const entries = captionsOnPage('p', 2, text)
const first = attachCaption(region, entries[0])
const revised = attachCaption(region, entries[2])
const mark = { source: first, note: '待核对', id: 'a' }

describe('题注发现与核对', () => {
  it('单独成行的表号只与紧邻标题合并，章节号不回退成分隔符', () => {
    const page =
      'TABLE IV\r\nVALIDATION SCORES\n图 2.1所示的现象\nTable 5\n\nAnother unrelated paragraph\n图 7\n表 6. 误差分布'
    const rows = captionsOnPage('p', 2, page)
    expect(rows.map((r) => r.quote)).toEqual(['TABLE IV VALIDATION SCORES', '表 6. 误差分布'])
    expect(page.slice(rows[0].start, rows[0].end)).toBe('TABLE IV\r\nVALIDATION SCORES')
  })
  it('识别编号和分隔符，完整保留重复题注原页偏移', () => {
    for (const line of [
      '图 1.2：损失函数',
      '附图S2 模型结构',
      '表三 测试集',
      'Figure 1: Results',
      'Fig. 2(a). Input tensor',
      'Table IV. Measurements',
      'Supplementary Figure S2. Panel A',
      '图１２：消融结果',
    ])
      expect(looksLikeCaption(line), line).toBe(true)
    expect(entries).toHaveLength(3)
    expect(entries[0].start).toBe(2)
    expect(entries[0].quote).toBe(entries[2].quote)
    expect(entries[0].start).not.toBe(entries[2].start)
    for (const source of entries) expect(text.slice(source.start, source.end)).toBe(source.quote)
  })
  it('排除正文提及、目录、纯编号、数字噪声和无文字页', () => {
    for (const line of [
      '图 2 所示的框架',
      '图 2 中的参数见附录',
      '表 4 给出关键参数',
      'Figure 2 shows results.',
      'In Table 3, foo',
      'Figure 3. Results ........ 45',
      'Fig. 1.',
      'Table 6 2024',
      'Figure 3 and Figure 4 are similar',
      'Table 4. Is listed on page 2',
      'Figure title',
      '图像生成的应用',
    ])
      expect(looksLikeCaption(line), line).toBe(false)
    expect(captionsOnPage('p', 1, '')).toEqual([])
  })
  it('手动匹配只返回原文，空输入、错误页码或无坐标不能成为题注', () => {
    const [s] = selectedText(region, text, 'both groups USE the SAME')
    expect(s.quote).toBe('Both groups use the same')
    expect(selectedText(region, text, '补写的内容')).toEqual([])
    expect(selectedText(region, text, ' ')).toEqual([])
    expect(attachCaption(region, { ...s, page: 1 })).toBe(region)
    expect(attachCaption(region, { ...s, paperId: 'q' })).toBe(region)
    expect(attachCaption(region, { ...s, start: undefined })).toBe(region)
    expect(attachCaption(region, { ...s, rect: region.rect })).toBe(region)
    expect(attachCaption(region, s)).toEqual({ ...s, rect: region.rect })
  })
  it('图表和题注共同保存，转出时保留核对文字及备注，独立修订不覆盖引文', () => {
    expect(hasCaption(first)).toBe(true)
    expect(annotationText(mark)).toBe(fig + '\n\n待核对')
    expect(annotationText({ ...mark, note: fig })).toBe(fig)
    expect(annotationText({ ...mark, source: entries[0] })).toBe('待核对')
    expect(removeCaption(revised)).toEqual(region)
    expect(first.start).toBe(2)
    expect(revised.start).toBeGreaterThan(first.start!)
    expect(pageMarks('p', 2, [mark], [revised])).toEqual([{ source: first, id: 'a' }])
  })
  it('同一题注不重复列出，重名不同位置保留，手动关联也进入图表目录', () => {
    const second = {
      ...mark,
      id: 'm',
      source: attachCaption(region, selectedText(region, text, 'use the same')[0]),
    }
    const rows = indexedCaptions(entries, [mark, second])
    expect(rows).toHaveLength(4)
    expect(rows[0].mark?.id).toBe('a')
    expect(rows[1].mark?.id).toBe('m')
    expect(rows[3].source).toBe(entries[2])
  })
})
