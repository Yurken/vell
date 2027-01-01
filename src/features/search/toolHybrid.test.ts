import { afterEach, expect, it, vi } from 'vitest'
import { createProject, type Paper } from '../../shared/model'
import { TaskAliases } from '../actions/aliases'
import { projectTool } from '../assistant/projectTools'
import { routedRecords, searchRecords } from '../mcp/searchRecords'
import { sameSearchRecords, searchable } from './toolRecords'
import { hybridSearch, type HybridAccess } from './toolHybrid'
import { vectorSettings, limit } from './vectorSearch'

function setup() {
  const controller = new AbortController()
  const project = createProject('授权项目')
  const ask = vi.fn(async () => true)
  const guard = vi.fn()
  const access: HybridAccess = { project, origin: 'Vell 助手', signal: controller.signal, ask, guard }
  const invoke = vi.fn(async (_cmd: string, { input }: { input: string[] }) => input.map(() => [1, 0]))
  const settings = { port: '11434', model: 'test' }
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(settings) })
  const run = (query = '检索问题') => hybridSearch(query, searchable([project], true), access)
  return { project, controller, ask, invoke, settings, run }
}
afterEach(() => vi.unstubAllGlobals())

it.each(['auto', 'hybrid'])('助手和 MCP 仅按关键词查找 LaTeX 代码和书目，%s 不向向量服务传递源码', async (mode) => {
  const { project, controller, invoke, ask } = setup()
  const draft = project.drafts[0]
  const head = '本地导言'
  const tail = '本地文末'
  const body = '正文样例'
  const bib = '独立书目文本'
  const query = '怎样处理声学回声？'
  const part = '前置内容。'.repeat(164) + '🧪 声学回声的衰减机制。'
  draft.tex = { head, tail }
  draft.texProject = {
    main: 'local.tex',
    files: [{ name: 'private.tex', text: part }, { name: 'private.bib', text: bib }],
  }
  draft.blocks = [{ id: 'block', text: body }]
  const ids = new TaskAliases(project)
  const args = { query, kind: 'draft', mode }
  const access = { signal: controller.signal, ask, project, guard: () => {}, ids }
  const internal = { ...access, origin: 'Vell 助手' as const }
  const external = { ...access, origin: '外部 MCP 客户端' as const }
  const request = async (name: string, data: Record<string, unknown>) =>
    (await projectTool(project, name, data, controller.signal, ids.alias, internal)).result
  const find = () => request('search_project', args)
  const search = () => routedRecords(external, args)
  ask.mockResolvedValueOnce(false).mockResolvedValueOnce(false)
  expect(await find()).toEqual({ status: 'cancelled' })
  expect(await search()).toEqual({ status: 'cancelled' })
  expect(invoke).not.toHaveBeenCalled()
  const local = { snippet: expect.stringContaining('声学回声'), match: '关键词' }
  const assistant = await find() as { items: { offset: number; snippet: string; id: string }[] }
  expect(assistant.items).toMatchObject([{ ...local, id: 'draft:1' }])
  expect(JSON.stringify(assistant.items)).not.toContain('similarity')
  const [{ offset, snippet, id }] = assistant.items
  expect(offset).toBeGreaterThan(360)
  const read = await request('read_project', { id, offset })
  expect(read).toMatchObject({ text: expect.stringContaining(snippet) })
  const mcp = await search() as { items: { texMatch?: { offset: number; length: number }; snippet: string }[] }
  const tex = mcp.items.filter((row) => row.texMatch)
  expect(tex).toMatchObject([{ ...local, texMatch: { name: 'private.tex' } }])
  expect(tex[0]).not.toHaveProperty('similarity')
  const range = tex[0].texMatch!
  expect(range.offset).toBeGreaterThan(360)
  expect(part.slice(range.offset, range.offset + range.length)).toBe(tex[0].snippet)
  expect(invoke.mock.calls.flatMap(([, args]) => args.input)).toEqual([
    query, draft.title, body, query, draft.title, body,
  ])
  expect(JSON.stringify(ask.mock.calls)).not.toMatch(/\.tex|\.bib|独立书目|本地导言|本地文末|前置内容/)
  for (const text of [head, tail, bib]) {
    const args = { query: text, mode: 'keywords' }
    const hit = { items: expect.arrayContaining([expect.objectContaining({ snippet: expect.stringContaining(text) })]) }
    expect(await request('search_project', args)).toMatchObject(hit)
    expect(await searchRecords([project], args, external.guard)).toMatchObject(hit)
  }
})

it('附属源码不占用向量额度，只有源码编号命中时也无需发送查询', async () => {
  const { project, invoke, run } = setup()
  project.drafts[0].tex = { head: '序'.repeat(limit * 360) + 'R995 实测数据', tail: '' }
  expect(await run('R995')).toMatchObject({
    status: 'fallback', mode: 'keywords', message: expect.stringContaining('LaTeX'),
    matches: [{ match: '关键词', snippet: expect.stringContaining('R995') }],
  })
  expect(invoke).not.toHaveBeenCalled()
})

it.each([false, true])('混合命中按实测字段定位，不误读更早的预期、论文值或参数，回退=%s', async (offline) => {
  const { project, controller, invoke, ask } = setup()
  const result = 'MRR=0.347'
  project.runs = [{
    id: 'hidden-run', name: 'R28', created: 1, result,
    config: 'token=fixture-secret\r\n🌿 参数 ' + result,
    expected: result + '9' + '期'.repeat(7300),
    reported: result,
    log: 'private-log',
  }]
  const args = { query: 'R28 MRR', kind: 'run', mode: 'hybrid' }
  const ids = new TaskAliases(project)
  const access = { signal: controller.signal, ask, project, guard: () => {}, ids }
  if (offline) invoke.mockRejectedValue(new Error('offline'))
  const request = async (name: string, data: Record<string, unknown>) =>
    (await projectTool(project, name, data, controller.signal, ids.alias, { ...access, origin: 'Vell 助手' })).result
  const found = await request('search_project', args) as { items: { id: string; offset: number }[] }
  const state = { status: offline ? 'fallback' : 'completed', items: [expect.objectContaining({ snippet: result })] }
  expect(found).toMatchObject(state)
  expect(found).toMatchObject({ message: expect.stringMatching(/参数或日志.*mode=keywords/) })
  const { id, offset } = found.items[0]
  expect(id).toBe('run:1')
  expect(offset).toBeGreaterThan(7300)
  expect(await request('read_project', { id, offset })).toMatchObject({ text: result + '\n日志 · private-log' })
  const external = await routedRecords({ ...access, origin: '外部 MCP 客户端' }, args)
  expect(external).toMatchObject(state)
  expect(JSON.stringify(external)).not.toMatch(/offset|locate|field|private-log|fixture-secret/)
  expect(JSON.stringify(found)).not.toMatch(/private-log|hidden-run|fixture-secret|0\.3479/)
  expect(ask).toHaveBeenCalledTimes(2)
  expect(invoke.mock.calls.flatMap(([, args]) => args.input)).toEqual(
    offline ? [args.query, args.query] : [args.query, 'R28\n' + result, args.query, 'R28\n' + result],
  )
})

it('混合检索的命中位置保留 UTF-16 偏移和读回时的脱敏换行，不取前面的同文', async () => {
  const { project, controller, invoke, ask } = setup()
  const line = '这里是目标片段。'
  const result = '🌿\r\n' + line
  project.runs = [{
    id: 'r', name: '基线', created: 1, result, config: '密码=fixture-secret',
    reported: result, log: '',
  }]
  const ids = new TaskAliases(project)
  const access = { signal: controller.signal, ask, project, guard: () => {}, ids, origin: 'Vell 助手' as const }
  const args = { query: line, kind: 'run', mode: 'hybrid' }
  const found = await projectTool(project, 'search_project', args, controller.signal, ids.alias, access)
  const { id, snippet, offset } = (found.result as { items: { id: string; snippet: string; offset: number }[] }).items[0]
  expect(snippet).toBe('🌿\n' + line)
  const read = await projectTool(project, 'read_project', { id, offset }, controller.signal, ids.alias)
  expect(read.result).toMatchObject({ text: snippet })
  expect(JSON.stringify(invoke.mock.calls)).not.toContain('fixture-secret')
})

it('脱敏不把解释合入实测，相同文字在两个字段间移动也需重新授权', async () => {
  const { project, controller, invoke, ask } = setup()
  const interpretation = '改善来自学习率调整'
  project.runs = [{
    id: 'r', name: '基线', created: 1, config: interpretation,
    result: 'token=fixture-secret\n实测 1.24', interpretation, log: '',
  }]
  const changed = structuredClone(project)
  changed.runs[0].result += '\n' + interpretation
  changed.runs[0].interpretation = ''
  expect(sameSearchRecords(project, changed)).toBe(false)
  const ids = new TaskAliases(project)
  const access = { signal: controller.signal, ask, project, guard: () => {}, ids, origin: 'Vell 助手' as const }
  const args = { query: interpretation, kind: 'run', mode: 'hybrid' }
  const found = await projectTool(project, 'search_project', args, controller.signal, ids.alias, access)
  const { id, offset } = (found.result as { items: { id: string; offset: number }[] }).items[0]
  const read = await projectTool(project, 'read_project', { id, offset }, controller.signal, ids.alias)
  expect(read.result).toMatchObject({ text: interpretation })
  expect(JSON.stringify(invoke.mock.calls)).not.toContain('fixture-secret')
})

it('正文重复 PDF 引文或读取空段时不误挂出处，读到实际引文后才返回', async () => {
  const { project, controller } = setup()
  const quote = '相同摘要'
  const source = { paperId: 'paper', page: 2, quote }
  project.papers.push({ id: 'paper', title: '文献' } as Paper)
  const text = quote + '图'.repeat(7100)
  project.notes.push({ id: 'n', text, source, modified: 0 })
  const read = (offset: number) => projectTool(project, 'read_project', { id: 'note:1', offset }, controller.signal)
  expect((await read(0)).sources).toBeUndefined()
  expect((await read(text.length)).sources).toEqual([source])
  source.quote = ''
  const tail = (await read(text.length)).result as { text: string }
  expect((await read(text.length + tail.text.length)).sources).toBeUndefined()
})

it('混合检索跨字段核对实验名，向量服务收到原片段，失败回退也不混入相邻编号', async () => {
  const { project, run, invoke } = setup()
  project.runs = ['R280', 'R28'].map((name, index) => ({
    id: name,
    name,
    config: '',
    log: '',
    created: 1,
    result: '实验已完成',
    interpretation: 'MRR 为 ' + (index ? '0.347' : '0.999'),
  }))
  const query = 'r-28 MRR'
  const answer = { matches: [{ snippet: 'MRR 为 0.347', record: { localId: 'R28' } }] }
  expect(await run(query)).toMatchObject({ status: 'completed', ...answer })
  const sent = invoke.mock.calls.flatMap(([, args]) => args.input)
  expect(sent).toContain('MRR 为 0.347')
  expect(sent.join(' ')).not.toMatch(/R280|0\.999/)
  expect(sent).not.toContain('R28\nMRR 为 0.347')
  invoke.mockClear()
  expect(await run('R27')).toMatchObject({ status: 'fallback', matches: [] })
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockRejectedValueOnce(Error('offline'))
  expect(await run(query)).toMatchObject({ status: 'fallback', ...answer })
})

it('只从本机选项读取模型与十进制端口，未启用、超限和空白查询不触发确认或发送', async () => {
  const { project, settings, run, ask, invoke } = setup()
  for (const port of ['', '0', '65536', 'https://example.org', '0x10', '-1', '1e2'])
    expect(vectorSettings({ port, model: 'test' })).toBeUndefined()
  settings.model = ''
  expect(await run()).toMatchObject({ status: 'unavailable' })
  settings.model = 'test'
  await expect(run('   ')).rejects.toThrow()
  await expect(run('x'.repeat(257))).rejects.toThrow()
  project.notes = [{ id: 'note', text: '长'.repeat(limit * 360), modified: 1 }]
  expect(await run()).toMatchObject({ status: 'unavailable' })
  expect(ask).not.toHaveBeenCalled()
  expect(invoke).not.toHaveBeenCalled()
})

it('检索授权只涵盖当前服务，变更模型或停止请求不会降级交付任何结果', async () => {
  const { settings, run, ask, invoke, controller } = setup()
  ask.mockImplementationOnce(async () => {
    settings.model = 'other'
    return true
  })
  await expect(run()).rejects.toThrow('已变化')
  expect(invoke).not.toHaveBeenCalled()
  invoke.mockImplementationOnce(async () => {
    controller.abort()
    return [[1, 0]]
  })
  await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
  expect(invoke).toHaveBeenCalledTimes(1)
})

it('首批向量在途取消后不发下一批或交付部分结果', async () => {
  const { project, run, invoke, controller } = setup()
  project.notes = Array.from({ length: 40 }, (_, i) => ({ id: String(i), text: '条目' + i, modified: i }))
  invoke.mockResolvedValueOnce([[1, 0]]).mockImplementationOnce(async (_cmd, { input }) => {
    controller.abort()
    return input.map(() => [1, 0])
  })
  await expect(run()).rejects.toMatchObject({ name: 'AbortError' })
  expect(invoke).toHaveBeenCalledTimes(2)
  expect(invoke.mock.calls[1][1].input).toHaveLength(16)
})

it('本机模型不可用时只返回关键词候选，不向请求方返回内部错误、伪相似度或原文出处', async () => {
  const { project, invoke, run } = setup()
  project.notes = [{ id: 'n', text: '消融实验显示误差增大。', modified: 1 }]
  invoke.mockRejectedValueOnce(new Error('private-error-127.0.0.1'))
  const result = await run('消融 误差')
  expect(result).toMatchObject({
    mode: 'keywords',
    status: 'fallback',
    candidateOnly: true,
    matches: [{ match: '关键词', snippet: '消融实验显示误差增大。' }],
  })
  expect(JSON.stringify(result)).not.toMatch(/private-error|127\.0\.0\.1|similarity|source/)
})

it('向量服务只收到检索词和许可的当前科研资料，不包含其他字段、疑似凭据或历史', async () => {
  const { project, invoke, run } = setup()
  const secret = 'DISTINCT-PRIVATE-SAMPLE'
  project.notes = [{ id: secret, title: '摘要', text: '结论\n密码=' + secret, modified: 1 }]
  project.runs = [{ id: 'r', name: '实验', config: secret, result: '结果', log: secret, created: 1 }]
  project.messages = [{ id: 'm', question: secret, answer: secret }]
  project.assistantMemories = [{ id: 'a', text: secret, updated: 1 }]
  project.drafts[0].memo = secret
  project.drafts[0].blocks[0].text = '段落'
  project.codeSnapshots = [
    { id: 'c', created: 1, name: secret, files: [{ path: 'run.py', text: secret, sha256: 'abc' }] },
  ]
  const answer = await run()
  expect(answer).toMatchObject({ status: 'completed', candidateOnly: true })
  const payload = invoke.mock.calls.flatMap(([, args]) => args.input).join('\n')
  for (const value of ['检索问题', '结论', '段落', '结果']) expect(payload).toContain(value)
  expect(payload).not.toContain(secret)
})
