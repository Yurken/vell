import { describe, expect, it } from 'vitest'
import { newNote, createPaper } from '../workspace/shared'
import { noteMarkdown, noteTitle, previewBlocks, searchNotes } from './shared'

describe('Markdown notes', () => {
  const paper = createPaper('id', '语义检索.pdf', 250)
  const source = { paperId: paper.id, page: 7, quote: 'Sample size\n32' }

  it('indexes the authored text, source title and underlying quote independently', () => {
    const note = newNote('## 样本量\n手动记录', source)
    expect(noteTitle(note)).toBe('样本量')
    expect(searchNotes([note, newNote('')], [paper], '语义 ３２ 记录')).toEqual([note])
    expect(searchNotes([note], [paper], 'Sample 100')).toEqual([])
    expect(noteTitle(newNote(''))).toBe('未命名笔记')
  })
  it('preserves a verbatim block quote when exporting an edited note', () => {
    const output = noteMarkdown(newNote('自写', source), [paper])
    expect(output).toContain('自写\n\n---')
    expect(output).toContain('语义检索 · 第 7 页')
    expect(output).toContain('> Sample size\n> 32')
    expect(noteMarkdown(newNote('# 自写'), [])).toBe('# 自写')
  })
  it('keeps HTML inert and distinguishes headings, paragraphs, quotes and bullets', () => {
    const blocks = previewBlocks('# 标题\r\n两行\n原文\n\n> 结论\n- <i>文字</i>')
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'quote', 'list'])
    expect(blocks[1].text).toBe('两行\n原文')
    expect(blocks[3].text).toBe('<i>文字</i>')
  })
})
