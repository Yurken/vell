import { describe, expect, it } from 'vitest'
import { newNote } from '../workspace/shared'
import { noteMarkdown, noteTitle, searchNotes, toAssistant } from './shared'
import { bindLink, indexNotes, noteLinks } from './links'
import { markdownNote } from './useMarkdownFiles'
const bytes = (text: string) => new TextEncoder().encode(text).buffer

describe('项目笔记链接', () => {
  it('通过标题或文件名解析并去重回链，忽略代码、反斜杠转义和网页地址', () => {
    const a = newNote(
      '# 甲\n[[乙]] [[B.md|相关笔记]] [[乙#章节]] #检索/语义 https://example.org/#abc\n' +
        '\x60[[不解析]] #隐藏\x60 \\[[不链接]]\n~~~\n[[代码]] #代码\n~~~',
    )
    const b = markdownNote('B.md', bytes('# 乙\n内容'))
    const index = indexNotes([a, b])
    expect(index.resolve(a, '乙')).toEqual([b])
    expect(index.resolve(a, 'b')).toEqual([b])
    expect(index.backlinks.get(b.id)).toEqual([a])
    expect(noteLinks(a).links).toEqual(['乙', 'B'])
    expect([...noteLinks(a).tags]).toEqual(['检索/语义'])
  })
  it('同名时不猜测目的笔记，用户选定后改名仍可跳转', () => {
    const a = newNote('# 测试\n[[同名]]'),
      b = newNote('# 同名\n第一个'),
      c = newNote('# 同名\n第二个')
    const notes = [a, b, c]
    const original = indexNotes(notes)
    expect(original.resolve(a, '同名')).toEqual([b, c])
    expect(original.backlinks.size).toBe(0)
    bindLink(a, '同名', c.id)
    c.text = '# 已改标题\n正文'
    const bound = indexNotes(notes)
    expect(bound.resolve(a, '同名')).toEqual([c])
    expect(bound.backlinks.get(c.id)).toEqual([a])
    expect(bound.backlinks.get(b.id)).toBeUndefined()
  })
  it('支持 front matter 标签、嵌套标签和精确筛选，原始 Markdown 导出不丢文本', () => {
    const text = '---\ntitle: "实验"\ntags: [统计, 评测, "case study"]\n---\n# 章节\n测试 #统计/模型'
    const a = markdownNote('sample.md', bytes(text))
    const b = markdownNote('后续.markdown', bytes('---\ntags:\n  - 复现\n---\n只有正文 #统计学'))
    const index = indexNotes([a, b])
    expect(noteTitle(a)).toBe('实验')
    expect(noteTitle(b)).toBe('后续')
    expect(searchNotes([a, b], [], '#统计', index)).toEqual([a])
    expect(searchNotes([a, b], [], '#case study', index)).toEqual([a])
    expect(searchNotes([a, b], [], '#复现', index)).toEqual([b])
    expect(noteMarkdown(a, [])).toBe(text)
  })
  it('只交付指定正文，保留来源锚点但不混入链接内容与改写前的引文', () => {
    const source = { paperId: 's', page: 2, quote: '原文' }
    const note = newNote('自写结论 [[更多]]', source)
    const prepared = toAssistant([note, newNote('')])
    expect(prepared.materials).toEqual([{ label: '笔记 · 自写结论 [[更多]]', text: note.text, source }])
    expect(prepared.materials[0].text).not.toContain('原文')
    expect(() => markdownNote('image.md', bytes('\0'))).toThrow('二进制')
    expect(() => markdownNote('bad.md', new Uint8Array([255, 255]).buffer)).toThrow('UTF-8')
  })
})
