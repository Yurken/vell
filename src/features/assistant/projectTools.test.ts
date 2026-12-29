import { beforeEach, expect, it, vi } from 'vitest'
import { createProject, paperTab, type Paper, type Project } from '../../shared/model'
import { projectTool } from './projectTools'
import { readOriginal } from '../search/useFullText'
import { cachedPages } from '../search/cache'
import { database } from '../workspace/storage'
import { openPdfDocument } from '../reader/pdfDocument'
import { getText } from '../reader/usePdfFind'

vi.mock('../search/useFullText', () => ({ readOriginal: vi.fn() }))
vi.mock('../search/cache', () => ({ cachedPages: vi.fn() }))
vi.mock('../workspace/storage', () => ({ database: { readPdf: vi.fn() } }))
vi.mock('../reader/pdfDocument', () => ({ openPdfDocument: vi.fn() }))
vi.mock('../reader/usePdfFind', () => ({ getText: vi.fn() }))
beforeEach(() => vi.resetAllMocks())

function request(p: Project, name: string, args: Record<string, unknown> = {}) {
  return projectTool(p, name, args, new AbortController().signal)
}

function project() {
  const p = createProject('当前项目')
  p.question = '怎样改进分割精度？'
  p.drafts[0].blocks[0].text = '段落实验'
  p.notes.push({ id: 'local-note', title: '新方案', text: '这是实验结论。', modified: 1 })
  p.view = 'notes'
  p.noteId = p.notes[0].id
  p.papers.push({
    id: 'local-paper',
    title: 'A new approach',
    page: 2,
    method: '实验办法',
    abstract: '论文摘要',
    annotations: [
      { id: 'local-mark', note: '实验备注', source: { page: 2, paperId: 'local-paper', quote: '论文原文' } },
    ],
  } as Paper)
  return p
}

it('无需手选资料即可从当前位置定位笔记，浏览时只列标题，全文和出处按需读取', async () => {
  const p = project()
  const catalog = await request(p, 'list_project')
  expect(catalog.result).toMatchObject({
    place: { module: 'notes', id: 'note:1' },
    counts: { paper: 1, annotation: 1, draft: 1, note: 1 },
    items: expect.arrayContaining([{ id: 'note:1', title: '新方案', kind: 'note' }]),
  })
  expect(JSON.stringify(catalog)).not.toMatch(/local-|实验结论|原文|摘要|怎样改进/)
  expect((await request(p, 'read_project', { id: 'note:1' })).result).toMatchObject({ text: p.notes[0].text })
  const search = await request(p, 'search_project', { query: '实验' })
  expect(search.result).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({ kind: 'paper', snippet: expect.stringContaining('实验办法') }),
      expect.objectContaining({ id: 'annotation:1', snippet: expect.stringContaining('实验备注') }),
      expect.objectContaining({ id: 'draft:1', snippet: expect.stringContaining('段落实验') }),
      expect.objectContaining({ id: 'note:1', snippet: expect.stringContaining('实验结论') }),
    ]),
  })
  const mark = await request(p, 'read_project', { id: 'annotation:1' })
  expect(mark.sources).toEqual([p.papers[0].annotations![0].source])
  expect(JSON.stringify(mark.result)).not.toContain('local-')
  p.view = 'write'
  expect((await request(p, 'list_project')).result).toMatchObject({
    place: { module: 'write', id: 'draft:1' },
  })
  expect(readOriginal).not.toHaveBeenCalled()
})

it('跨模块检索和读取只使用当前项目科研字段，排除私密内容、媒体、本地路径和疑似凭据', async () => {
  const p = project()
  p.assistantMemories = [{ id: 'a', text: 'private-memory', updated: 0 }]
  p.assistantDraft = 'private-draft'
  p.messages = [{ id: 'b', question: 'private-question', answer: 'private-answer' }]
  p.deletedNotes = [{ note: { ...p.notes[0], text: 'private-deleted' }, deleted: 0, position: 0 }]
  p.mindMaps = [
    {
      id: 'local-map',
      updated: 1,
      nodes: [{ id: 'c', topic: '主题', content: { note: '节点说明', picture: 'private-image' } }],
    },
  ]
  p.runs = [
    {
      id: 'd',
      name: '基线',
      config: 'lr=0.01',
      repository: '/private/local',
      log: 'token=private-log\nfinished',
      result: '85%',
      created: 2,
    },
  ]
  p.codeSnapshots = [
    {
      id: 'e',
      name: '训练脚本',
      created: 3,
      files: [
        { path: 'script.py', text: 'api_key="private-api"\nprint(123)', sha256: 'private-hash' },
        { path: '../private.py', text: 'private-path', sha256: '' },
      ],
    },
  ]
  p.submissions = [
    {
      id: 'f',
      draftId: p.draftId,
      venue: '会议',
      deadline: '',
      status: '准备中',
      comments: [{ id: 'g', text: '意见', reply: '回复', resolved: false }],
    },
  ]
  const catalog = (await request(p, 'list_project')).result as { items: { id: string }[] }
  const bodies = await Promise.all(catalog.items.map(({ id }) => request(p, 'read_project', { id })))
  const raw = JSON.stringify([catalog, ...bodies.map((b) => b.result)])
  expect(raw).not.toMatch(/private|local-|\/private/)
  for (const text of ['节点说明', 'finished', '85%', 'lr=0.01', 'print(123)', '意见', '回复'])
    expect(raw).toContain(text)
  expect((await request(p, 'search_project', { query: 'private' })).result).toMatchObject({ items: [] })
  expect((await request(p, 'search_project', { query: 'PRINT(123)', kind: 'code' })).result).toMatchObject({
    items: [{ id: 'code:1' }],
  })
})

it('原文仅允许用当前文献别名访问，保留当前页、命中页和引用锚点', async () => {
  const p = project()
  p.view = paperTab(p.papers[0].id)
  p.peek = { paperId: p.papers[0].id, page: 3, zoom: 1, scroll: 0 }
  const catalog = await request(p, 'list_project', { kind: 'paper' })
  expect(catalog.result).toMatchObject({ place: { module: 'pdf', id: 'paper:1', page: 3 } })
  for (const id of ['note:1', 'other-project-paper', 'local-paper', 'paper:2', 'paper:01'])
    await expect(request(p, 'read_paper', { id, page: 1 })).rejects.toThrow()
  expect(readOriginal).not.toHaveBeenCalled()
  vi.mocked(readOriginal).mockResolvedValue({
    reused: true,
    pages: ['private-other-page', '文献中的 \nResult', ''],
  })
  const found = await request(p, 'search_paper', { id: 'paper:1', query: '中的result' })
  expect(found.result).toMatchObject({ pageCount: 3, items: [{ page: 2, snippet: '文献中的 \nResult' }] })
  vi.mocked(cachedPages).mockResolvedValue(['private-other-page', '文献中的 \nResult', ''])
  const read = await request(p, 'read_paper', { id: 'paper:1', page: 2 })
  expect(read.result).toMatchObject({ page: 2, text: '文献中的 \nResult' })
  expect(JSON.stringify(read.result)).not.toMatch(/local-paper|private-other-page/)
  expect(found.sources).toEqual(read.sources)
  expect(read.sources).toEqual([{ paperId: 'local-paper', page: 2, quote: '' }])
  expect(readOriginal).toHaveBeenCalledWith('local-paper', expect.any(AbortSignal))
  for (const page of [3, 4]) await expect(request(p, 'read_paper', { id: 'paper:1', page })).rejects.toThrow()
  vi.mocked(cachedPages).mockResolvedValue(undefined)
  vi.mocked(database.readPdf).mockRejectedValue(new Error('private-path'))
  await expect(request(p, 'read_paper', { id: 'paper:1', page: 1 })).rejects.toThrow('暂时无法读取')
})

it('无索引的长篇文献按页解析，查阅后释放文档', async () => {
  const doc = { numPages: 500 }
  const destroy = vi.fn().mockResolvedValue(undefined)
  vi.mocked(database.readPdf).mockResolvedValue(new Uint8Array([1]))
  vi.mocked(openPdfDocument).mockReturnValue({
    promise: Promise.resolve(doc),
    destroy,
  } as unknown as ReturnType<typeof openPdfDocument>)
  vi.mocked(getText).mockResolvedValue('目标页')
  const read = await request(project(), 'read_paper', { id: 'paper:1', page: 321 })
  expect(read.result).toMatchObject({ text: '目标页', page: 321, pageCount: 500 })
  expect(database.readPdf).toHaveBeenCalledWith('local-paper')
  expect(getText).toHaveBeenCalledWith(doc, 321)
  expect(getText).toHaveBeenCalledTimes(1)
  expect(readOriginal).not.toHaveBeenCalled()
  expect(destroy).toHaveBeenCalledTimes(1)
})

it('项目列表、片段和长文本分页，限制结果体积并且不截断字符', async () => {
  const p = createProject('长文')
  const text = '\u0001'.repeat(6999) + '📑' + '测量'.repeat(250)
  p.notes = Array.from({ length: 40 }, (_, i) => ({ id: String(i), title: '记录' + i, text, modified: 1 }))
  const one = await request(p, 'list_project', { kind: 'note' })
  expect(one.result).toMatchObject({ nextOffset: 32 })
  expect((await request(p, 'list_project', { kind: 'note', offset: 32 })).result).toMatchObject({
    nextOffset: null,
    items: expect.arrayContaining([expect.objectContaining({ id: 'note:40' })]),
  })
  const search = await request(p, 'search_project', { kind: 'note', query: '测量' })
  expect(search.result).toMatchObject({ nextOffset: 12 })
  const a = await request(p, 'read_project', { id: 'note:1' })
  expect(a.result).toMatchObject({ text: text.slice(0, 6999), nextOffset: 6999 })
  expect((await request(p, 'read_project', { id: 'note:1', offset: 6999 })).result).toMatchObject({
    text: text.slice(6999),
    nextOffset: null,
  })
  for (const { result } of [one, search, a])
    expect(new TextEncoder().encode(JSON.stringify(result)).byteLength).toBeLessThan(48 * 1024)
})

it('拒绝越权参数、伪造工具和取消后的 PDF 请求', async () => {
  const p = project()
  for (const args of [
    { kind: 'messages' },
    { kind: '__proto__' },
    { offset: -1 },
    { offset: 0.7 },
    { projectId: 'other' },
  ])
    await expect(request(p, 'list_project', args)).rejects.toThrow()
  await expect(request(p, 'toString')).rejects.toThrow()
  await expect(request(p, 'search_project', { query: '' })).rejects.toThrow()
  await expect(request(p, 'read_paper', { id: 'paper:1', page: 0 })).rejects.toThrow()
  await expect(
    projectTool(p, 'read_paper', { id: 'paper:1', page: 2 }, AbortSignal.abort()),
  ).rejects.toThrow()
  expect(readOriginal).not.toHaveBeenCalled()
})
