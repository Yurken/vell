import { expect, it } from 'vitest'
import type { TextItem } from 'pdfjs-dist/types/src/display/api'
import { createPaper } from '../workspace/shared'
import { indexPage, sourceAt } from './shared'
import { pdfLines, selectedLines, translationSource } from './pdfLines'
import { changeTranslations, linePrompt, parseLineReply, validTranslations } from './lineTranslations'
import { fitTranslation } from './inPlace'

const item = (str: string, x: number, y: number, width: number, hasEOL = false, size = 10): TextItem => ({
  str,
  width,
  height: size,
  hasEOL,
  dir: 'ltr',
  fontName: 'F1',
  transform: [size, 0, 0, size, x, 100 - y],
})

function page(items: TextItem[]) {
  const indexed = indexPage(items)
  const lines = pdfLines(items, indexed, { transform: [1, 0, 0, -1, 0, 100] })
  return { ...indexed, lines }
}

const paperId = 'a'.repeat(64)
const source = { paperId, page: 1, quote: 'First', start: 0, end: 5 }
const entry = { id: 'x', source, language: '中文', text: '第一行' }
const rows = page([
  item('First', 10, 20, 66, true),
  item('Second', 10, 32, 66, true),
  item('Other', 110, 20, 66, true),
  item('column', 110, 32, 66, true),
  item('Entire width', 10, 75, 180, true),
])

it('按视觉行合并单词和上标，保留真正选中的半行及 UTF-16 位置，换栏独立', () => {
  const p = page([
    item('See ', 10, 10, 18),
    item('A', 28, 10, 8),
    item('2', 36, 6, 4, false, 6),
    item(' in', 41, 10, 8),
    item('experiments', 10, 22, 65),
    item('other column', 110, 22, 70, true),
  ])
  const source = sourceAt(paperId, 1, p.text, { start: 4, end: p.text.indexOf('ments') })!
  const lines = selectedLines(source, p)
  expect(lines.map((e) => e.quote)).toEqual(['A2 in', 'experi'])
  expect(p.lines).toHaveLength(3)
  expect(p.text.slice(lines[1].start, lines[1].end)).toBe('experi')
  const prompt = linePrompt(lines, '英语')
  expect(prompt).not.toContain('A2 in')
  expect(prompt).toContain('L1')
  for (const secret of ['See', 'ments', 'other column', paperId]) expect(prompt).not.toContain(secret)
})

it('拒绝错误锚点、重复原句未指明位置和竖排文字，不猜测译文编号', () => {
  const p = page([item('First', 10, 20, 40, true), item('First', 10, 30, 40, true)])
  expect(() => selectedLines({ ...source, start: undefined, end: undefined }, p)).toThrow()
  expect(() => selectedLines({ ...source, start: 2 }, rows)).toThrow()
  expect(() => selectedLines(source, page([{ ...item('First', 10, 10, 10), dir: 'ttb' }]))).toThrow()
  expect(parseLineReply('[{"id":2,"text":"乙"},{"id":1,"text":"甲"}]', 2)).toEqual(['甲', '乙'])
  for (const bad of [
    '甲\n乙',
    '[{"id":1,"text":"甲"}]',
    '[{"id":1,"text":"甲"},{"id":1,"text":"乙"}]',
    '[{"id":1,"text":"甲"},{"id":2,"text":" "}]',
    '[{"id":1,"text":"甲"},{"id":3,"text":"乙"}]',
  ])
    expect(parseLineReply(bad, 2)).toBeUndefined()
})

it('同一选区重新翻译保留编号，撤回及错误批次不产生部分更改，原文和批注保持独立', () => {
  const paper = createPaper(paperId, 'demo.pdf', 42)
  const [one] = changeTranslations(paper, { action: 'save', lines: [entry] })
  changeTranslations(paper, { action: 'hide', ids: [one.id] })
  expect(paper.lineTranslations![0].hidden).toBe(true)
  const [two] = changeTranslations(paper, { action: 'save', lines: [{ ...entry, text: '第一' }] })
  expect(two.id).toBe(one.id)
  expect(two.hidden).toBeUndefined()
  expect(paper.annotations).toBeUndefined()
  expect(validTranslations(paper)).toBe(true)
  expect(() =>
    changeTranslations(paper, {
      action: 'save',
      lines: [entry, { ...entry, source: { ...source, paperId: 'other' } }],
    }),
  ).toThrow()
  expect(paper.lineTranslations).toEqual([two])
  expect(() => changeTranslations(paper, { action: 'delete', ids: [one.id, 'gone'] })).toThrow()
  expect(paper.lineTranslations).toEqual([two])
  changeTranslations(paper, { action: 'delete', ids: [one.id] })
  expect(paper.lineTranslations).toBeUndefined()
})

it('跨行句子保留完整选区，原文按实际位置而非字数定位', () => {
  const span = sourceAt(paperId, 1, rows.text, { start: 2, end: 10 })!
  const anchor = translationSource(span, rows)
  expect(anchor).toMatchObject({ start: 2, end: 10, quote: 'rst Seco' })
  expect(selectedLines(anchor, rows).map((s) => s.quote)).toEqual(['rst', 'Seco'])
})

it('互相重叠的翻译保留两份，切换或删除均不影响无关的句子', () => {
  const paper = createPaper(paperId, 'demo.pdf', 42)
  const [first] = changeTranslations(paper, { action: 'save', lines: [entry] })
  const [overlap, other] = changeTranslations(paper, {
    action: 'save',
    lines: [
      { ...entry, source: { ...source, start: 1, quote: 'irst' } },
      { ...entry, source: { ...source, start: 5, end: 11, quote: 'Second' } },
    ],
  })
  expect(paper.lineTranslations?.map((x) => !!x.hidden)).toEqual([true, false, false])
  changeTranslations(paper, { action: 'show', ids: [first.id] })
  expect(paper.lineTranslations?.map((x) => !!x.hidden)).toEqual([false, true, false])
  changeTranslations(paper, { action: 'delete', ids: [overlap.id] })
  expect(paper.lineTranslations?.map((x) => x.id)).toEqual([first.id, other.id])
})

it('按原选区宽度分配译文，不拆开组合字符，超长内容保留全文入口', () => {
  const slot = { left: 20, top: 2, width: 41, height: 12, fontSize: 10 }
  const measure = (s: string) => Array.from(s.normalize('NFC')).length
  const text = '结果明确，得出é'.normalize('NFD')
  const fitted = fitTranslation(text, [slot, { ...slot, top: 14, width: 51 }], measure)
  expect(fitted.map((s) => s.value).join('')).toBe(text)
  expect(fitted[1].value.startsWith('，')).toBe(false)
  expect(fitted[1].top).toBe(14)
  expect(fitted[1].value.endsWith('é'.normalize('NFD'))).toBe(true)
  const [long] = fitTranslation('预测结果与实验数据相符合', [slot], measure)
  expect(long.more).toBe(true)
  expect(long.value.endsWith('…')).toBe(true)
  expect(long.value.length * long.fontSize).toBeLessThanOrEqual(slot.width)
})

function paragraph(text: string, widths: number[]) {
  const measure = (s: string) =>
    Array.from(s, (ch) => (ch.codePointAt(0)! < 128 ? 0.5 : 1)).reduce((sum, width) => sum + width, 0)
  const slots = widths.map((n, i) => ({
    left: 8,
    top: 12 * i,
    width: n * 10 + 0.5,
    height: 12,
    fontSize: 10,
  }))
  const rows = fitTranslation(text, slots, measure)
  for (const row of rows) expect(measure(row.value) * row.fontSize).toBeLessThanOrEqual(row.width)
  return rows
}

it('按段落自然换行，短译文不为填满原文尾行而硬拆，中文软换行不留空格', () => {
  const rows = paragraph('基于知识\n图谱的推理（KG）。', [15, 2])
  expect(rows.map((r) => r.value)).toEqual(['基于知识图谱的推理（KG）。', ''])
  expect(rows.every((r) => r.fontSize === 10)).toBe(true)
  const result = paragraph('我们进行了三次独立实验，以测量准确率的变化。', [19, 17])
  expect(result[1].value.length).toBeGreaterThan(3)
})

it('合排英文学术引文和三元组，括号、标点及连字符不单独悬在行首行尾', () => {
  const text =
    '研究受到关注（Smith et al., 2017; Huang et al., 2020）。图-结构化数据以三元组存储，例如（Alice, livesIn, Toronto）。'
  const rows = paragraph(text, [22, 22, 22, 3])
  const rendered = rows.map((r) => r.value).join('\n')
  expect(rendered.replace(/\s/g, '')).toBe(text.replace(/\s/g, ''))
  for (const group of ['Smith et al., 2017', 'Huang et al., 2020', '图-结构', '（Alice, livesIn, Toronto）'])
    expect(rendered).toContain(group)
  expect(rendered).not.toMatch(/[（-]\n|\n[，。）-]/)
  expect(new Set(rows.map((r) => r.fontSize)).size).toBe(1)
})

it('英文按词断行，过窄的尾行不缩小整段，全文入口可移到前一行', () => {
  const rows = paragraph('Measure temporal knowledge graphs', [10, 10, 0.01])
  expect(rows.map((r) => r.value)).toEqual(['Measure temporal', 'knowledge graphs', ''])
  expect(rows[0].fontSize).toBe(10)
  const clipped = paragraph('研究使用的数据来自多个地区的长期观测结果。', [6, 0.01])
  expect(clipped[0].value).toMatch(/^研究.+…$/)
  expect(clipped[0].more).toBe(true)
  expect(clipped[0].fontSize).toBeGreaterThanOrEqual(7.6)
})
