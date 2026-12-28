// @vitest-environment jsdom
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { createProject, currentDraft, newBlock, type WebExcerpt } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { draftFigures } from '../writing/figures'
import { exportWord } from './export'

vi.mock('../writing/figures', () => ({ draftFigures: vi.fn() }))

const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC'
const crop = { data: 'data:image/png;base64,' + png, width: 4, height: 2 }

function unpack(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const documents = new Map<string, Document>()
  for (const [path, data] of Object.entries(files)) {
    if (path.endsWith('.png')) continue
    const doc = new DOMParser().parseFromString(strFromU8(data), 'application/xml')
    expect(doc.getElementsByTagName('parsererror').length, path).toBe(0)
    documents.set(path, doc)
  }
  const body = documents.get('word/document.xml')!
  const xml = [...documents.keys()].map((name) => strFromU8(files[name])).join('\n')
  return { files, body, xml, documents }
}
const nodes = (doc: Document | Element, name: string) => Array.from(doc.getElementsByTagName(name))
const words = (element: Document | Element) =>
  nodes(element, 'w:t')
    .map((item) => item.textContent)
    .join('')

function scenario() {
  const p = createProject('PRIVATE-project')
  const draft = currentDraft(p)
  const paper = {
    ...createPaper('PRIVATE-source', '/Users/PRIVATE/file.pdf', 100),
    title: 'PRIVATE-current title',
    authors: '陈晓',
    year: '2023',
    venue: '学术期刊',
    doi: '10.0000/sample',
    tags: 'PRIVATE-tag',
    abstract: 'PRIVATE-abstract',
  }
  p.papers = [createPaper('never-cited', 'PRIVATE-uncited.pdf', 10), paper]
  p.notes = [{ id: 'note', text: 'PRIVATE-note', modified: 12 }]
  p.runs = [
    {
      id: 'run',
      name: 'PRIVATE-run',
      config: 'PRIVATE-config',
      result: 'PRIVATE-result',
      log: 'PRIVATE-log',
      created: 3,
    },
  ]
  p.messages = [{ id: 'chat', question: 'PRIVATE-question', answer: 'PRIVATE-answer' }]
  const web: WebExcerpt = {
    id: 'PRIVATE-web',
    title: '试验数据指南',
    authors: '王舟',
    year: '2024',
    doi: '',
    url: 'https://openreview.net/forum?id=paper_1&token=PRIVATE-key#PRIVATE-fragment',
    accessed: '2025-02-03',
    quote: 'PRIVATE-web-excerpt',
  }
  draft.title = '中文稿件 & Δ <模型> 🐾'
  draft.memo = 'PRIVATE-memo'
  draft.frozenPapers = [{ ...paper, title: '冻结书目' }]
  const source = { paperId: paper.id, page: 7, quote: 'PRIVATE-original' }
  draft.blocks = [
    newBlock('引言', true),
    { ...newBlock('保留网页引用。'), web },
    { ...newBlock('保留用户撰写的实验总结。'), source, noteId: 'note', runId: 'run' },
    { ...newBlock('再次引用。'), source: { ...source, page: 9 } },
    { ...newBlock('再次引用网页。'), web },
  ]
  return { p, draft }
}

describe('可编辑 Word 稿件', () => {
  it('正文首次引用排序、重复引用、页码、历史书目和访问日期一致，私有字段不入包', async () => {
    const { p, draft } = scenario()
    const before = structuredClone(p)
    const { body, xml, files, documents } = unpack(await exportWord(p, draft))
    expect(p).toEqual(before)
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/footer1.xml',
      'word/styles.xml',
    ])
    const paragraphs = nodes(body, 'w:p')
    const lines = paragraphs.map(words)
    expect(lines.slice(0, 7)).toEqual([
      draft.title,
      '引言',
      '保留网页引用。 [1]',
      '保留用户撰写的实验总结。 [2，第 7 页]',
      '再次引用。 [2，第 9 页]',
      '再次引用网页。 [1]',
      '参考文献',
    ])
    expect(lines[7]).toContain(
      '[1]王舟. 试验数据指南. 2024. https://openreview.net/forum?id=paper_1. 访问日期 2025-02-03',
    )
    expect(lines[8]).toContain('[2]陈晓. 冻结书目. 学术期刊. 2023. DOI: 10.0000/sample')
    expect(lines).toHaveLength(9)
    expect(nodes(body, 'w:pStyle').map((n) => n.getAttribute('w:val'))).toEqual([
      'Title',
      'Heading1',
      'BodyText',
      'BodyText',
      'BodyText',
      'BodyText',
      'Heading1',
      'Bibliography',
      'Bibliography',
    ])
    expect(nodes(body, 'w:hyperlink').map((n) => n.getAttribute('w:anchor'))).toEqual([
      'VellRef1',
      'VellRef2',
      'VellRef2',
      'VellRef1',
    ])
    expect(nodes(body, 'w:bookmarkStart').map((n) => n.getAttribute('w:name'))).toEqual([
      'VellRef1',
      'VellRef2',
    ])
    expect(nodes(documents.get('word/footer1.xml')!, 'w:fldSimple')[0].getAttribute('w:instr')).toBe('PAGE')
    expect(xml).not.toMatch(/PRIVATE|TargetMode=|r:link=|w:instrText|w:altChunk|\.bin|file:\/\//)
  })

  it('对 XML 标记和无效字符作文本处理，保留分行、制表位、空格与中文', async () => {
    const p = createProject('测试')
    const d = currentDraft(p)
    d.blocks = [newBlock('  中文\tA < B & C\r\n</w:t><w:object/>\u0000\uD800尾  ')]
    const { body } = unpack(await exportWord(p, d))
    expect(words(nodes(body, 'w:p')[1])).toBe('  中文A < B & C</w:t><w:object/>��尾  ')
    expect(nodes(body, 'w:tab')).toHaveLength(1)
    expect(nodes(body, 'w:br')).toHaveLength(1)
    expect(nodes(body, 'w:object')).toHaveLength(0)
    expect(words(body)).not.toContain('参考文献')
  })

  it('仅嵌入勾选的 PNG 选区，保持宽高比并保留可编辑段落', async () => {
    const { p, draft } = scenario()
    const block = draft.blocks[2]
    block.figure = true
    block.source!.rect = { x: 0, y: 0, w: 0.5, h: 0.5 }
    vi.mocked(draftFigures).mockResolvedValueOnce(new Map([[2, crop]]))
    const { body, files, documents, xml } = unpack(await exportWord(p, draft))
    expect(files['word/media/figure1.png']).toEqual(Uint8Array.from(atob(png), (c) => c.charCodeAt(0)))
    const ext = nodes(body, 'wp:extent')[0]
    expect(Number(ext.getAttribute('cx')) / Number(ext.getAttribute('cy'))).toBe(2)
    const image = nodes(body, 'a:blip')[0].getAttribute('r:embed')
    const rels = nodes(documents.get('word/_rels/document.xml.rels')!, 'Relationship')
    expect(rels.find((rel) => rel.getAttribute('Id') === image)?.getAttribute('Target')).toBe(
      'media/figure1.png',
    )
    expect(words(body)).toContain(block.text)
    expect(xml).not.toMatch(/PRIVATE|TargetMode=|r:link=/)
  })

  it('保留用户手写路径和命令示例，不夹带内部工作区路径', async () => {
    const { p, draft } = scenario()
    const command = 'python run.py --input /Users/example/research --output C:\\Users\\demo\\test.txt'
    draft.blocks.push(newBlock(command))
    const parts = unpack(await exportWord(p, draft))
    expect(words(parts.body)).toContain(command)
    expect(parts.xml).not.toContain('/Users/PRIVATE/')
  })

  it('可以引用已移除但仍保存的文献，拒绝失效的来源和页码', async () => {
    const { p, draft } = scenario()
    delete draft.frozenPapers
    const paper = p.papers.pop()!
    p.removedPapers = [{ paper, removed: 10, topicIds: [] }]
    expect(words(unpack(await exportWord(p, draft)).body)).toContain(paper.title)
    delete p.removedPapers
    await expect(exportWord(p, draft)).rejects.toThrow('来源')
    p.papers.push(paper)
    draft.blocks[2].source!.page = 0
    await expect(exportWord(p, draft)).rejects.toThrow('页码')
  })

  it('拒绝丢失或越界选区、外部图片及伪装成 PNG 的内容', async () => {
    const { p, draft } = scenario()
    const block = draft.blocks[2]
    block.figure = true
    await expect(exportWord(p, draft)).rejects.toThrow('选区')
    block.source!.rect = { x: 0.6, y: 0, w: 0.5, h: 0.5 }
    await expect(exportWord(p, draft)).rejects.toThrow('选区')
    block.source!.rect.x = 0.5
    for (const data of ['https://invalid.example/image', 'data:image/png;base64,PHN2Zz4=']) {
      vi.mocked(draftFigures).mockResolvedValueOnce(new Map([[2, { ...crop, data }]]))
      await expect(exportWord(p, draft)).rejects.toThrow('插图')
    }
  })
})
