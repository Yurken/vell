import { beforeEach, expect, it, vi } from 'vitest'
import { createProject, paperTab, type Paper, type Project } from '../../shared/model'
import { projectTool } from './projectTools'
import { screened } from './projectRecords'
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

it('查阅资料时按行过滤中英文分隔符标注的凭据，不改写前后的 LaTeX 命令', () => {
  for (const separator of [':', '：', '=', '＝']) {
    const source = '\\section{实验}\n% 密码' + separator + '示例值\n\\label{tab:test}'
    expect(screened(source)).toBe('\\section{实验}\n[已略去疑似凭据]\n\\label{tab:test}')
  }
})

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

it('关键词模式跨段排序、去重并按本轮编号和 UTF-16 偏移读回，精确模式不自动扩展', async () => {
  const p = project()
  const query = '为什么按时间切分数据？'
  p.notes[0].text = '只在训练集拟合数据标准化参数。'
  const prefix = '🌱无关内容。'.repeat(300)
  const reason = '采用时间顺序切分训练集与测试集，避免未来信息泄漏。'
  p.notes.push({
    id: 'local-raw',
    title: '切分策略',
    text: 'api_key=private-credential\n' + prefix + reason + '\n' + prefix + reason,
    modified: 2,
  })
  p.question = query
  const args = { query, kind: 'note', limit: 1 }
  expect((await request(p, 'search_project', { ...args, mode: 'exact' })).result).toEqual({
    items: [],
    nextOffset: null,
  })
  const search = (offset = 0) => request(p, 'search_project', { ...args, mode: 'keywords', offset })
  const first = await search()
  for (const mode of [undefined, 'auto']) {
    expect((await request(p, 'search_project', { ...args, mode })).result).toMatchObject({
      ...first.result as object, status: 'fallback',
    })
  }
  expect(first.result).toMatchObject({
    mode: 'keywords',
    total: 2,
    nextOffset: 1,
    items: [{ id: 'note:2', kind: 'note', snippet: expect.stringContaining(reason) }],
  })
  expect(first.sources).toBeUndefined()
  expect(JSON.stringify(first)).not.toMatch(/local-|private-credential/)
  const [hit] = (first.result as { items: { id: string; offset: number; snippet: string }[] }).items
  expect(hit.offset).toBeGreaterThan(1000)
  expect(hit.snippet.length).toBeLessThanOrEqual(420)
  const read = await request(p, 'read_project', { id: hit.id, offset: hit.offset })
  expect((read.result as { text: string }).text.startsWith(hit.snippet)).toBe(true)
  expect((await search(1)).result).toMatchObject({ total: 2, nextOffset: null, items: [{ id: 'note:1' }] })
  expect((await search(2)).result).toMatchObject({ items: [], nextOffset: null })
})

it('支持标题、跨切片的词和中英混写，关键词不查对话、记忆和密钥', async () => {
  const p = project()
  const secret = 'privatequery'
  p.assistantMemories = [{ id: 'a', text: secret, updated: 0 }]
  p.messages = [{ id: 'b', question: secret, answer: secret }]
  p.notes.push({ id: 'x', title: '标题别名', text: '', modified: 1 })
  p.notes[0].text = '中'.repeat(359) + '突发特征MRR提升\n密码=' + secret
  const find = async (query: string) =>
    (await request(p, 'search_project', { query, mode: 'keywords' })).result
  expect(await find('别名')).toMatchObject({ items: [{ id: 'note:2', offset: 0, snippet: '' }] })
  expect(await find('突发')).toMatchObject({
    items: [{ id: 'note:1', snippet: expect.stringContaining('突发特征') }],
  })
  expect(await find('MRR')).toMatchObject({ items: [{ id: 'note:1' }] })
  expect(await find(secret)).toMatchObject({ items: [] })
  for (const args of [
    { mode: 'bad' },
    { limit: -1 },
    { limit: 1.2 },
    { limit: 13 },
    { projectId: 'other' },
  ])
    await expect(request(p, 'search_project', { query: 'MRR', ...args })).rejects.toThrow()
  await expect(request(p, 'list_project', { mode: 'keywords' })).rejects.toThrow()
  await expect(request(p, 'search_project', { query: 'MRR', limit: 20 })).rejects.toThrow(/limit.*1 到 12/)
  await expect(request(p, 'search_project', { query: 'MRR', kind: 'notes' })).rejects.toThrow(/kind.*note、/)
  await expect(request(p, 'search_project', { query: 'MRR', 'private-field': 'do-not-echo' }))
    .rejects.toThrow('该工具只接受 kind、query、mode、limit、offset。')
})

it('无标题笔记不把整行当作命中标题，跨分段仍可按原始偏移核对', async () => {
  const p = project()
  p.notes[0].title = ''
  const text = '🌿'.repeat(930) + 'TKG-007的验证值为0.381。'
  p.notes[0].text = text
  const search = await request(p, 'search_project', { kind: 'note', query: 'TKG-007 验证', mode: 'keywords' })
  const [hit] = (search.result as { items: { offset: number; snippet: string }[] }).items
  expect(hit.offset).toBeGreaterThan(1500)
  expect(hit.snippet).toContain('TKG-007')
  expect(text.slice(hit.offset, hit.offset + hit.snippet.length)).toBe(hit.snippet)
})

it('按实验编号检索先核对标题和片段，逐字模式仍可查编号前缀', async () => {
  const p = project()
  const lead = '说明。'.repeat(250)
  p.notes = [
    { id: 'a', title: 'TKG-420', text: lead + '批量大小为 20。', modified: 1 },
    { id: 'b', title: 'TKG-42', text: lead + '批量大小为 24。', modified: 1 },
  ]
  const query = 'tkg_42 批量大小'
  const found = await request(p, 'search_project', { query, kind: 'note', mode: 'keywords' })
  expect(found.result).toMatchObject({
    total: 1,
    items: [{ id: 'note:2', snippet: expect.stringContaining('24。') }],
  })
  const { items } = found.result as { items: { id: string; offset: number; snippet: string }[] }
  const [{ id, offset, snippet }] = items
  expect((await request(p, 'read_project', { id, offset })).result).toMatchObject({ text: snippet })
  const exact = await request(p, 'search_project', { query: 'TKG-42', kind: 'note', mode: 'exact' })
  expect(exact.result).toMatchObject({ items: [{ title: 'TKG-420' }, { title: 'TKG-42' }] })
})

it('独立标题与正文开头重复时，后面的指标仍沿用标题编号，排除相邻编号', async () => {
  const p = project()
  p.notes = ['R270', 'R27'].map((title, i) => ({
    id: title,
    title,
    text: title + '\n' + '方法说明。'.repeat(300) + 'MRR 实测为 ' + (i ? '0.347' : '0.999'),
    modified: 1,
  }))
  const reply = await request(p, 'search_project', { kind: 'note', query: 'R27 MRR 实测', mode: 'keywords' })
  expect(reply.result).toMatchObject({
    total: 1,
    unmatchedIdentifiers: [],
    items: [{ id: 'note:2', snippet: expect.stringContaining('0.347'), identifierMatches: { title: ['R27'] } }],
  })
})

it('工具按页区分正文、标题与通用关键词，不能把格式偏好当作缺失实验的数据', async () => {
  const p = project()
  p.notes = [
    { id: 'style', title: '汇报格式', text: 'MRR 保留三位小数。', modified: 1 },
    { id: 'a', title: 'R28', text: '实测 MRR 为 0.347。', modified: 1 },
    { id: 'b', title: 'R270', text: 'R270 实测 MRR 为 0.399。', modified: 1 },
  ]
  const search = async (query: string, offset = 0, mode = 'keywords') =>
    (await request(p, 'search_project', { query, kind: 'note', mode, offset, limit: 1 })).result
  expect(await search('R27 的 MRR')).toMatchObject({
    candidateOnly: true,
    unmatchedIdentifiers: ['R27'],
    items: [{ title: '汇报格式', identifierMatches: { snippet: [], title: [] } }],
  })
  const comparison = '对比 R28、Ｒ２７、r_28 的 MRR'
  expect(await search(comparison)).toMatchObject({
    unmatchedIdentifiers: ['R27'],
    nextOffset: 1,
    items: [{ id: 'note:2', identifierMatches: { snippet: [], title: ['R28'] } }],
  })
  expect(await search(comparison, 1)).toMatchObject({
    unmatchedIdentifiers: ['R28', 'R27'],
    nextOffset: null,
    items: [{ id: 'note:1', identifierMatches: { snippet: [], title: [] } }],
  })
  expect(await search('R270')).toMatchObject({
    unmatchedIdentifiers: [],
    items: [{ identifierMatches: { snippet: ['R270'], title: [] } }],
  })
  expect(await search('R27', 0, 'exact')).toMatchObject({
    candidateOnly: true,
    message: expect.stringContaining('更长的编号'),
    items: [{ title: 'R270' }],
  })
  expect(await search('MRR')).not.toHaveProperty('unmatchedIdentifiers')
})

it('大段关键词扫描可中途取消，不返回已命中的结果', async () => {
  const p = project()
  p.notes[0].text = '数据集切分。'.repeat(12000)
  const controller = new AbortController()
  const pending = projectTool(p, 'search_project', { query: '切分', mode: 'keywords' }, controller.signal)
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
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
  expect(found.sources).toBeUndefined()
  expect(read.sources).toEqual([{ paperId: 'local-paper', page: 2, quote: '' }])
  expect(readOriginal).toHaveBeenCalledWith('local-paper', expect.any(AbortSignal))
  for (const page of [3, 4]) await expect(request(p, 'read_paper', { id: 'paper:1', page })).rejects.toThrow()
  vi.mocked(cachedPages).mockResolvedValue(undefined)
  vi.mocked(database.readPdf).mockRejectedValue(new Error('private-path'))
  await expect(request(p, 'read_paper', { id: 'paper:1', page: 1 })).rejects.toThrow('暂时无法读取')
})

it('检索 PDF 按页返回候选，只有读取实际文字才提供引用位置', async () => {
  const p = project()
  const pages = Array.from({ length: 9 }, (_, i) => '介绍'.repeat(50) + '实验 ' + i + '   ')
  vi.mocked(readOriginal).mockResolvedValue({ reused: true, pages })
  vi.mocked(cachedPages).mockResolvedValue(pages)
  const id = 'paper:1'
  const search = (offset: number) => request(p, 'search_paper', { id, query: '实验', offset })
  const first = await search(0)
  expect(first.sources).toBeUndefined()
  expect(first.result).toMatchObject({ candidateOnly: true, nextOffset: 8 })
  const last = await search(8)
  expect(last.sources).toBeUndefined()
  expect(last.result).toMatchObject({
    candidateOnly: true,
    items: [{ page: 9, offset: 36, snippet: pages[8].slice(36) }],
    nextOffset: null,
  })
  const read = (offset: number) => request(p, 'read_paper', { id, page: 9, offset })
  await expect(read(pages[8].length)).rejects.toThrow()
  expect((await read(pages[8].length - 1)).sources).toBeUndefined()
  expect((await read(36)).sources).toEqual([{ paperId: 'local-paper', page: 9, quote: '' }])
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
