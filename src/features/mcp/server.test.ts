import { test, expect } from 'vitest'
import { createProject, emptyWorkspace, currentProject } from '../../shared/model'
import { WorkspaceStore } from '../workspace/store'
import type { Access, Args } from './access'
import { actions } from '../actions/catalog'
import { createServer } from './server'

async function fixture(access: Partial<Access> = {}, save = true) {
  const w = emptyWorkspace()
  w.settings.baseUrl = 'https://model.example.invalid/not-public'
  const p = currentProject(w)
  const hidden = createProject('隐藏的项目')
  p.messages.push({ id: 'conversation', question: '未授权问题', answer: '未授权回答' })
  p.notes.push({ id: 'note', text: '一段可见的摘录', modified: 1 })
  w.projects.push(hidden)
  let data = JSON.stringify(w)
  const store = new WorkspaceStore({
    load: async () => ({ data, revision: 1 }),
    save: async (version, value) => {
      if (!save) throw Error('workspace_conflict')
      data = value
      return version + 1
    },
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  let active = true
  const handle = createServer(
    store,
    { write: false, privateRecords: false, projectId: p.id, ...access },
    () => active,
  )
  const send = async (method: string, params: Args = {}) =>
    (await handle({ jsonrpc: '2.0', id: 7, method, params })) as unknown as {
      result: {
        tools: { name: string }[]
        structuredContent: Args
        isError?: boolean
        content: { text: string }[]
      }
      error?: { code: number }
    }
  const call = (tool: string, args: Args = {}) =>
    send('tools/call', { name: 'vell_' + tool, arguments: args })
  return {
    store,
    p,
    hidden,
    send,
    call,
    handle,
    close: () => {
      active = false
    },
  }
}

test('两代协议发现工具、资源与提示，不泄露设置、其他项目和未授权对话', async () => {
  const { p, hidden, send, call, handle, close } = await fixture()
  expect(await send('initialize', { protocolVersion: '2025-11-25' })).toMatchObject({
    result: { protocolVersion: '2025-11-25', capabilities: { resources: {}, tools: {}, prompts: {} } },
  })
  expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
  expect(await send('server/discover')).toMatchObject({
    result: { resultType: 'complete', cacheScope: 'private' },
  })
  const list = await send('tools/list', {
    _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' },
  })
  expect(list.result).toMatchObject({ resultType: 'complete' })
  const names = list.result.tools.map((t) => t.name)
  expect(names).toHaveLength(31)
  expect(names).toContain('vell_export_note')
  expect(names).not.toContain('vell_list_memories')
  expect(names).toContain('vell_list_line_translations')
  expect(names).toContain('vell_list_notes')
  expect(names).not.toContain('vell_save_note')
  expect(names).not.toContain('vell_switch_model')
  expect(names).not.toContain('vell_check_update')
  expect((await call('check_update', { projectId: p.id })).error?.code).toBe(-32602)
  expect((await call('switch_model', { projectId: p.id })).error?.code).toBe(-32602)
  expect(names).not.toContain('vell_list_messages')
  for (const r of [
    await call('list_projects'),
    await send('resources/list'),
    await call('get_project', { projectId: p.id }),
    await call('search', { query: '未授权' }),
  ]) {
    const raw = JSON.stringify(r)
    for (const secret of ['未授权回答', hidden.name, hidden.id, 'not-public'])
      expect(raw).not.toContain(secret)
  }
  expect(await send('resources/read', { uri: 'vell://projects/' + hidden.id })).toMatchObject({
    error: { code: -32002 },
  })
  expect(
    JSON.stringify(await send('resources/read', { uri: 'vell://projects/' + p.id + '/notes' })),
  ).toContain('可见的摘录')
  expect(await send('prompts/get', { name: 'project_review', arguments: { projectId: p.id } })).toMatchObject(
    { result: { messages: [{ role: 'user' }] } },
  )
  expect((await call('save_note', { projectId: p.id, text: 'x' })).error?.code).toBe(-32602)
  close()
  expect((await call('list_projects')).error).toBeDefined()
})

test('MCP 智能检索按范围分流，向量不可用时仍限定原项目、文档和分页', async () => {
  const { p, hidden, store, call } = await fixture()
  const find = async (query: string, extra: Args = {}) =>
    (await call('search', { query, kind: 'note', mode: 'auto', ...extra })).result
  store.editProject(p.id, (x) => {
    x.notes[0].text = 'R28 实测 MRR 为 0.34，测试集按时间划分。'
    x.notes.push({ id: 'second', text: 'R280 MRR 为 0.347，训练集按时间划分。', modified: 2 })
    x.assistantMemories = [{ id: 'private', text: 'R28 私有记忆', updated: 1 }]
    x.question = '时间划分的项目说明'
  })
  expect((await call('find_actions', { query: '智能检索' })).result.structuredContent).toMatchObject({
    actions: [{ name: 'vell_search' }],
  })
  for (const query of ['R28 MRR', '0.34', '“R28 实测”']) {
    const response = (await find(query)).structuredContent
    expect(response).toMatchObject({
      mode: query.startsWith('“') ? 'exact' : 'keywords', items: [{ noteId: 'note' }],
    })
    expect(JSON.stringify(response)).not.toMatch(/私有记忆|R280|0\.347/)
  }
  const question = '如何按时间划分？'
  const first = (await find(question, { limit: 1 })).structuredContent
  expect(first).toMatchObject({ status: 'fallback', mode: 'keywords', total: 2, nextOffset: 1 })
  const next = (await find(question, { offset: first.nextOffset })).structuredContent
  expect(next).toMatchObject({ total: 2, nextOffset: null })
  expect(JSON.stringify([first, next])).not.toMatch(/项目说明|私有记忆/)
  expect((await find(question, { projectId: hidden.id })).isError).toBe(true)
  expect((await find('a'.repeat(257))).isError).toBe(true)
  const multi = await fixture({ projectId: undefined })
  expect((await multi.call('search', { query: question, mode: 'auto' })).result.isError).toBe(true)
})

test('MCP 按共享权限提供项目 Wiki 提示，可查证、取消、保存与读回关联记忆', async () => {
  const { vi } = await import('vitest')
  const { memoryWikiPrompt } = await import('../assistant/memoryWiki')
  const { subscribe, snapshot } = await import('../actions/approval')
  const name = 'memory_wiki'
  const scope = '实验记录'
  for (const access of [{ write: true }, { privateRecords: true }]) {
    const { p, send } = await fixture(access)
    expect(JSON.stringify(await send('prompts/list'))).not.toContain(name)
    expect((await send('prompts/get', { name, arguments: { projectId: p.id, scope } })).error).toBeDefined()
  }
  const { p, hidden, send, call } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const get = (extra: Args) => send('prompts/get', { name, arguments: { projectId, scope, ...extra } })
  expect(JSON.stringify(await send('prompts/list'))).toContain(name)
  for (const invalid of [{ scope: '  ' }, { scope: 'x'.repeat(501) }, { projectId: hidden.id }, { allow: true }])
    expect((await get(invalid)).error).toBeDefined()
  expect((await get({})).result).toMatchObject({
    messages: [{ role: 'user', content: { text: expect.stringContaining(memoryWikiPrompt(scope)) } }],
  })
  const list = async () => (await call('list_memories', { projectId })).result.structuredContent
  expect((await list()).total).toBe(0)
  const { record } = (await call('get_record', { projectId, collection: 'notes', id: 'note' })).result.structuredContent as {
    record: { id: string; text: string }
  }
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let approve = false
  const stop = subscribe(() => snapshot()?.respond(approve))
  try {
    const save = async () => (await call('save_memory', {
      projectId, recall: 'relevant', text: '实验记录\n' + record.text,
      sources: [{ noteId: record.id, sourceQuote: record.text }],
    })).result.structuredContent
    expect(await save()).toMatchObject({ status: 'cancelled' })
    expect((await list()).total).toBe(0)
    approve = true
    expect(await save()).toMatchObject({ status: 'saved', sourceStatus: 'current' })
    expect(await list()).toMatchObject({ total: 1, items: [{ noteId: 'note', recall: 'relevant' }] })
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('只读 MCP 混合检索逐次确认，限正在共享的项目，取消或撤权时不继续送入本机向量服务', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { call, p, hidden, store, close } = await fixture()
  const args = { projectId: p.id, mode: 'hybrid', kind: 'note', query: '英文查询' }
  const sample = 'Some recorded evidence'
  store.editProject(p.id, (x) => {
    x.notes[0].text = sample
    x.assistantMemories = [{ id: 'private-a', text: 'private-memory', updated: 1 }]
    x.runs.push({
      id: 'r',
      name: 'private-run',
      config: 'private-config',
      result: 'private-result',
      log: 'private-log',
      created: 1,
    })
    x.drafts[0].memo = 'private-memo'
  })
  let grant = false
  let revoke = false
  let reviews = 0
  const invoke = vi.fn(async (cmd: string, { input }: { input: string[] }) => {
    expect(cmd).toBe('local_embeddings')
    if (revoke) close()
    return input.map(() => [1, 0])
  })
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('window', Object.assign(new EventTarget(), { __TAURI_INTERNALS__: { invoke } }))
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ model: 'local-only', port: '11434' }) })
  const stop = subscribe(() => {
    const review = snapshot()
    if (!review) return
    expect(review.origin).toBe('外部 MCP 客户端')
    expect(JSON.stringify(review)).not.toContain(sample)
    reviews++
    review.respond(grant)
  })
  try {
    for (const extra of [
      { projectId: hidden.id },
      { port: 1234 },
      { model: 'other' },
      { kind: 'code' },
      { mode: 'exact' },
      { query: ' ' },
    ])
      expect((await call('search', { ...args, ...extra })).result.isError).toBe(true)
    expect(reviews).toBe(0)
    expect((await call('search', args)).result.structuredContent).toEqual({ status: 'cancelled' })
    expect(invoke).not.toHaveBeenCalled()
    grant = true
    const response = (await call('search', args)).result.structuredContent
    expect(response).toMatchObject({
      status: 'completed',
      mode: 'hybrid',
      candidateOnly: true,
      items: [{ projectId: p.id, noteId: 'note', snippet: sample, match: '语义', similarity: 1 }],
    })
    const [hit] = response.items as Args[]
    expect(
      (await call('get_record', { projectId: p.id, id: hit.noteId, collection: 'notes' })).result
        .structuredContent,
    ).toMatchObject({ record: { text: sample } })
    expect(invoke.mock.calls.map(([, a]) => a.input)).toEqual([[args.query], [sample]])
    expect(JSON.stringify(response)).not.toMatch(/private-|11434|local-only/)
    revoke = true
    const revoked = await call('search', args)
    expect(revoked.error?.code).toBe(-32000)
    expect(JSON.stringify(revoked)).not.toContain(sample)
    expect(invoke).toHaveBeenCalledTimes(3)
    expect(reviews).toBe(3)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('只读 MCP 可发现关键词模式，按相关度跨授权项目分页，使用记录编号核对正文', async () => {
  const { p, hidden, store, send, call } = await fixture({ projectId: undefined })
  const query = '为什么按时间切分数据？'
  const answer = '采用时间顺序切分训练集与测试集，避免未来信息泄漏。'
  store.editProject(p.id, (x) => {
    x.notes[0].text = '预处理数据'
  })
  store.editProject(hidden.id, (x) => {
    x.notes.push({ id: 'match', title: '切分策略', text: answer, modified: 2 })
  })
  expect((await send('tools/list')).result.tools.find((t) => t.name === 'vell_search')).toMatchObject({
    description: expect.stringContaining('unmatchedIdentifiers'),
    inputSchema: { properties: { mode: { enum: ['exact', 'keywords', 'hybrid', 'auto'] } } },
  })
  expect((await call('find_actions', { query: '编号匹配' })).result.structuredContent).toMatchObject({
    actions: [{ name: 'vell_search' }],
  })
  expect((await call('find_actions', { query: '关键词排序' })).result.structuredContent).toMatchObject({
    actions: [{ name: 'vell_search' }],
  })
  expect((await call('search', { query })).result.structuredContent).toMatchObject({ items: [] })
  const args = { mode: 'keywords', query, limit: 1 }
  const first = (await call('search', args)).result.structuredContent
  expect(first).toMatchObject({
    total: 2,
    mode: 'keywords',
    nextOffset: 1,
    items: [{ projectId: hidden.id, noteId: 'match', snippet: answer }],
  })
  const [hit] = first.items as Args[]
  const read = await call('get_record', { projectId: hit.projectId, collection: 'notes', id: hit.noteId })
  expect(read.result.structuredContent).toMatchObject({ record: { text: answer } })
  expect(
    (await call('search', { ...args, offset: first.nextOffset })).result.structuredContent,
  ).toMatchObject({
    nextOffset: null,
    items: [{ projectId: p.id, noteId: 'note' }],
  })
  expect((await call('search', { ...args, projectId: p.id })).result.structuredContent).toMatchObject({
    total: 1,
  })
})

test('MCP 关键词可以读回论文、对比项和研读记录，忽略文件名、图像和其他论文的研读', async () => {
  const { p, store, call } = await fixture()
  const { createPaper } = await import('../workspace/shared')
  const paperId = 'b'.repeat(64)
  const study = {
    id: 's1',
    paperId,
    created: 1,
    task: '精读' as const,
    start: 1,
    count: 2,
    text: '关系预测的推导',
  }
  store.editProject(p.id, (x) => {
    x.papers.push({
      ...createPaper(paperId, 'forbidden.pdf', 42),
      title: '关系预测实验',
      method: '关系预测的模型',
      studies: [
        { ...study, figure: { origin: 'image', data: 'forbidden', rect: { x: 0, y: 0, w: 1, h: 1 } } },
        { ...study, id: 's2', paperId: 'other', text: 'forbidden' },
      ],
    })
  })
  const search = async (query: string) =>
    (await call('search', { mode: 'keywords', query })).result.structuredContent
  const found = await search('如何预测关系？')
  expect(found.total).toBe(3)
  expect(found.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ paperId, category: '文献' }),
      expect.objectContaining({ matrixCell: { paperId, field: 'method' } }),
      expect.objectContaining({ paperId, studyId: 's1', snippet: study.text }),
    ]),
  )
  expect(JSON.stringify(found)).not.toContain('forbidden')
  expect((await search('forbidden')).items).toEqual([])
  const hit = (found.items as Args[]).find((x) => x.studyId)!
  const read = await call('get_record', { projectId: hit.projectId, collection: 'studies', id: hit.studyId })
  expect(read.result.structuredContent).toMatchObject({ record: { text: study.text } })
})

test('MCP 关键词查询跨项目授权范围不变，区分同前缀的版本、前导零和后缀', async () => {
  const { p, hidden, store, call } = await fixture()
  store.editProject(hidden.id, (x) => {
    x.notes.push({ id: 'private', title: 'v2.1', text: '未公开数据', modified: 1 })
  })
  store.editProject(p.id, (x) => {
    x.notes = ['v2.10', 'v02.1', 'v2.1a', 'v2.1'].map((title) => ({
      id: title,
      title,
      text: '测量值记录',
      modified: 1,
    }))
  })
  const query = 'Ｖ２．１ 测量值'
  const args = { mode: 'keywords', query }
  expect((await call('search', args)).result.structuredContent.items).toMatchObject([
    { title: 'v2.1', snippet: '测量值记录' },
  ])
  expect((await call('search', { ...args, projectId: hidden.id })).result.isError).toBe(true)
})

test('MCP 搜索只汇报本页授权片段覆盖的编号，隐藏项目和脱敏行不计入', async () => {
  const { p, hidden, store, call } = await fixture()
  store.editProject(hidden.id, (x) => {
    x.notes.push({ id: 'hidden', title: 'R27', text: 'R27 的 MRR 为 0.778。', modified: 1 })
  })
  store.editProject(p.id, (x) => {
    x.notes = [
      { id: 'style', title: '格式', text: 'MRR 三位小数。\n密码=R27', modified: 1 },
      { id: 'r28', title: 'R28', text: 'MRR 为 0.347。', modified: 1 },
    ]
  })
  const args = { query: '对比 R28 和 R27 的 MRR', mode: 'keywords', limit: 1 }
  const first = (await call('search', args)).result.structuredContent
  expect(first).toMatchObject({
    candidateOnly: true,
    unmatchedIdentifiers: ['R27'],
    items: [{ noteId: 'r28', identifierMatches: { title: ['R28'], snippet: [] } }],
    nextOffset: 1,
  })
  const second = (await call('search', { ...args, offset: 1 })).result.structuredContent
  expect(second).toMatchObject({
    unmatchedIdentifiers: ['R28', 'R27'],
    items: [{ noteId: 'style', identifierMatches: { title: [], snippet: [] } }],
    nextOffset: null,
  })
  expect(JSON.stringify([first, second])).not.toMatch(/密码=|0\.778|identifierTitle/)
  expect((await call('search', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('search', { query: 'R28' })).result.structuredContent.message).toContain('更长的编号')
})

test('关键词搜索只返回允许的字段和可定位的段落，跨项目、错误模式或共享撤销均拒绝', async () => {
  const { p, hidden, store, call, close } = await fixture()
  const args = { mode: 'keywords', query: '突发特征 误差' }
  const privateText = '未授权私有信息'
  store.editProject(hidden.id, (x) => {
    x.question = args.query
  })
  store.editProject(p.id, (x) => {
    x.assistantMemories = [{ id: 'm', text: privateText, updated: 1 }]
    x.notes[0].text = '密码=' + privateText + '\n去掉突发特征后误差增大'
    x.runs.push({ id: 'r', name: '实验', log: privateText, result: '', config: privateText, created: 1 })
    x.drafts[0].memo = privateText
    x.drafts[0].blocks[0].text = '说明。'.repeat(210) + '模型误差增大'
    x.drafts[0].tex = { head: '文稿。'.repeat(210) + '突发特征改善', tail: '' }
  })
  const before = store.get().data!
  const found = (await call('search', args)).result.structuredContent
  expect(JSON.stringify(found)).not.toContain(privateText)
  expect(JSON.stringify(found)).not.toContain(hidden.id)
  const items = found.items as {
    snippet: string
    passage?: { offset: number; length: number }
    texMatch?: { offset: number; length: number }
  }[]
  expect(items).toHaveLength(3)
  const block = items.find((r) => r.passage)!
  const tex = items.find((r) => r.texMatch)!
  const draft = currentProject(before).drafts[0]
  for (const [text, hit, range] of [
    [draft.blocks[0].text, block, block.passage!],
    [draft.tex!.head, tex, tex.texMatch!],
  ] as const) {
    expect(range.offset).toBeGreaterThan(0)
    expect(text.slice(range.offset, range.offset + range.length)).toBe(hit.snippet)
  }
  expect((await call('search', { ...args, query: privateText })).result.structuredContent.items).toEqual([])
  for (const invalid of [
    { projectId: hidden.id },
    { mode: 'vector' },
    { query: '  ' },
    { query: 'x'.repeat(257) },
  ])
    expect((await call('search', { ...args, ...invalid })).result.isError).toBe(true)
  expect(store.get().data).toBe(before)
  store.editProject(p.id, (x) => {
    x.notes[0].text = '突发特征。'.repeat(15000)
  })
  const stale = call('search', args)
  store.editProject(p.id, (x) => {
    x.notes[0].text = '更新后的结论。'.repeat(15000)
  })
  const changed = await stale
  expect(changed.result.isError).toBe(true)
  expect(changed.result.content[0].text).toContain('项目已变化')
  expect(JSON.stringify(changed)).not.toContain('突发特征')
  const pending = call('search', args)
  close()
  const stopped = await pending
  expect(stopped.error?.code).toBe(-32000)
  expect(JSON.stringify(stopped)).not.toContain('突发特征')
})

test('授权的外部编辑和界面共用存档，能从笔记写入文稿并在重启后回到原稿', async () => {
  const { store, call, send, p, hidden } = await fixture({ write: true })
  const projectId = p.id
  const tools = (await send('tools/list')).result.tools.map((t) => t.name)
  expect(new Set(tools).size).toBe(tools.length)
  expect(tools).not.toContain('vell_create_project')
  expect(tools).toContain('vell_switch_model')
  expect(tools).toContain('vell_draw_diagram')
  expect(tools).toContain('vell_replay_diagram')
  expect(tools).toContain('vell_stream_diagram')
  expect(tools).toContain('vell_trace_diagram')
  expect(tools).toContain('vell_compile_draft')
  expect(tools).toContain('vell_check_update')
  expect(tools).toContain('vell_save_draft_file')
  expect(tools).toContain('vell_insert_tex_citation')
  expect(tools).toHaveLength(98)
  expect(tools).toContain('vell_set_note_premise')
  expect(tools).not.toContain('vell_save_memory')
  expect(tools).not.toContain('vell_delete_memory')
  expect(tools).not.toContain('vell_set_memory_pause')
  expect(tools).toContain('vell_stream_mindmap')
  expect(tools).not.toContain('vell_replay_mindmap')
  for (const extra of [{ log: '未授权' }, { codeSnapshotId: 'private' }]) {
    const refused = await call('save_run', { projectId, name: '未经授权的实验数据', ...extra })
    expect(refused.result.isError).toBe(true)
    expect(refused.result.content[0].text).toContain('未知参数')
  }
  const refused = await call('record_outcome', { projectId, runId: 'x', status: '失败', log: '未授权' })
  expect(refused.result.content[0].text).toContain('未知参数')
  const before = store.get().data
  for (const args of [
    { projectId: hidden.id, text: 'x' },
    { projectId, text: 'x', settings: {} },
    { projectId, text: '' },
  ]) {
    expect((await call('save_note', args)).result.isError).toBe(true)
  }
  expect(store.get().data).toBe(before)
  const text = '低温条件下的观察记录'
  const note = (await call('save_note', { projectId, text })).result.structuredContent
  const draft = (await call('save_draft', { projectId, title: '方法' })).result.structuredContent
  const block = (
    await call('save_paragraph', { projectId, draftId: draft.draftId, text, noteId: note.noteId })
  ).result.structuredContent
  expect(block.blockId).toBeTruthy()
  await call('open', { projectId, view: 'write', id: draft.draftId })
  expect(store.dirty()).toBe(false)
  await store.init()
  const current = currentProject(store.get().data!)
  expect(current.view).toBe('write')
  expect(current.draftId).toBe(draft.draftId)
  expect(current.drafts.find((d) => d.id === draft.draftId)?.blocks).toContainEqual(
    expect.objectContaining({ text, noteId: note.noteId }),
  )
  expect(JSON.stringify(await call('export_draft', { projectId }))).toContain(text)
  expect((await call('list_notes', { projectId, limit: 1 })).result.structuredContent.nextOffset).toBe(1)
  expect(
    (await call('get_record', { projectId, collection: 'notes', id: note.noteId })).result.structuredContent
      .record,
  ).toMatchObject({ text })
})
test('在项目概览定位指定的研究计划，拒绝错误的记录与未授权项目', async () => {
  const { call, store, p, hidden } = await fixture({ write: true })
  const projectId = p.id
  const { planId } = (await call('save_plan', { projectId, text: '核实样本数' })).result.structuredContent
  expect(planId).toBeTruthy()
  await call('save_plan', { projectId, text: '复现实验' })
  await call('open', { projectId, view: 'notes', id: 'note' })
  const before = store.get().data
  for (const args of [
    { projectId, view: 'home', id: 'note' },
    { projectId: hidden.id, view: 'home', id: planId },
    { projectId, view: 'plan' },
  ])
    expect((await call('open', args)).result.isError).toBe(true)
  expect(store.get().data).toBe(before)
  const result = await call('open', { projectId, view: 'home', id: planId })
  expect(result.result.structuredContent).toEqual({ projectId, view: 'home' })
  await store.init()
  const current = currentProject(store.get().data!)
  expect(current).toMatchObject({ view: 'home', planId, tabs: ['home', 'notes'] })
  expect(current.history?.back.at(-1)).toMatchObject({ tab: 'notes', noteId: 'note' })
})

test('完整授权支持新项目及可选的对话读取；只读取已完成消息', async () => {
  const { call, p, send } = await fixture({ write: true, projectId: undefined, privateRecords: true })
  const tools = (await send('tools/list')).result.tools
  expect(new Set(tools.map((t) => t.name))).toEqual(new Set(actions.map((t) => t.name)))
  expect(tools).toHaveLength(124)
  const run = await call('save_run', { projectId: p.id, name: '对照', log: '实验日志' })
  expect(run.result.isError).not.toBe(true)
  expect(JSON.stringify(await call('list_messages', { projectId: p.id }))).toContain('未授权回答')
  const created = (await call('create_project', { name: '新的课题' })).result.structuredContent
  expect((await call('get_project', { projectId: created.projectId })).result.structuredContent.name).toBe(
    '新的课题',
  )
})
test('插入引用拒绝只读共享和待确认时发生的书目变动，不会生成无效版本', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { p, call, store } = await fixture({ write: true })
  const { call: readOnly } = await fixture()
  const draft = { projectId: p.id, draftId: p.draftId }
  const args = { ...draft, fileName: 'method.tex', citationKey: 'time', afterText: '原文' }
  expect((await readOnly('insert_tex_citation', args)).error?.code).toBe(-32602)
  await call('save_draft_file', { ...draft, fileName: 'method.tex', text: '原文。' })
  await call('save_draft_file', { ...draft, fileName: 'refs.bib', text: '@book{time,title={A}}' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const stop = subscribe(() => {
    const approval = snapshot()
    if (!approval) return
    store.editProject(p.id, (project) => {
      project.drafts[0].texProject!.files[1].text = '@book{time,title={B}}'
    })
    approval.respond(true)
  })
  try {
    const changed = await call('insert_tex_citation', args)
    expect(changed.result.isError).toBe(true)
    expect(changed.result.content[0].text).toContain('文稿已变化')
    const d = currentProject(store.get().data!).drafts[0]
    expect(d.texProject!.files[0].text).toBe('原文。')
    expect(d.versions).toHaveLength(0)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('只读 MCP 能反查已授权论文，打开引用须写入授权，确认期间原文匹配失效则取消跳转', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { createPaper } = await import('../workspace/shared')
  const project = await fixture({ write: true })
  const readonly = await fixture()
  const paperId = 'a'.repeat(64)
  for (const { p, store, call } of [project, readonly]) {
    store.editProject(p.id, (x) => {
      x.papers.push({ ...createPaper(paperId, 'library.pdf', 10), doi: '10.1234/method' })
      x.drafts[0].texProject = {
        main: 'main.tex',
        files: [
          { name: 'method.tex', text: '引文\\cite{k}。' },
          { name: 'refs.bib', text: '@book{k,title={Method},doi={10.1234/method}}' },
        ],
      }
    })
    const info = await call('export_draft', { projectId: p.id, format: 'citation_uses', paperId })
    expect(info.result.structuredContent.record).toMatchObject({
      uses: [{ draftId: p.draftId, fileName: 'method.tex', citationKey: 'k', occurrence: 1 }],
    })
  }
  const target = { view: 'write', paperId, fileName: 'method.tex', citationKey: 'k' }
  expect(
    (await readonly.call('open', { ...target, projectId: readonly.p.id, id: readonly.p.draftId })).error
      ?.code,
  ).toBe(-32602)
  const { p, store, call } = project
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const stop = subscribe(() => {
    const approval = snapshot()
    if (!approval) return
    store.editProject(p.id, (x) => {
      x.papers[0].doi = '10.1234/revised'
    })
    approval.respond(true)
  })
  try {
    const stale = await call('open', { ...target, projectId: p.id, id: p.draftId })
    expect(stale.result.isError).toBe(true)
    expect(stale.result.content[0].text).toContain('不匹配')
    const live = currentProject(store.get().data!)
    expect(live.view).toBe(p.view)
    expect(live.history).toEqual(p.history)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 多文件文稿按共享范围查看与保存，断开共享后拒绝访问', async () => {
  const { p, call, hidden, close, store } = await fixture({ write: true })
  const args = { projectId: p.id, draftId: p.draftId }
  const file = { ...args, fileName: 'refs.bib', text: '@article{alpha,title={A title},year=2024}' }
  const denied = await fixture()
  expect(
    (await denied.call('save_draft_file', { ...file, projectId: denied.p.id, draftId: denied.p.draftId }))
      .error?.code,
  ).toBe(-32602)
  expect((await call('save_draft_file', { ...file, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('save_draft_file', file)).result.structuredContent.fileName).toBe('refs.bib')
  expect(
    (await call('save_draft_file', { ...args, fileName: 'part.tex', text: '\\cite{alpha}' })).result.isError,
  ).not.toBe(true)
  await store.init()
  expect(
    (await call('export_draft', { ...args, format: 'files' })).result.structuredContent.record,
  ).toHaveLength(3)
  expect(
    (await call('export_draft', { ...args, format: 'bibliography' })).result.structuredContent.record,
  ).toMatchObject({ entries: [{ title: 'A title', uses: [{ file: 'part.tex' }] }] })
  const match = await call('search', { projectId: p.id, query: 'A title' })
  expect(match.result.structuredContent.items).toMatchObject([
    { draftId: p.draftId, texMatch: { name: 'refs.bib', offset: file.text.indexOf('A title'), length: 7 } },
  ])
  expect((await call('search', { projectId: hidden.id, query: 'A title' })).result.isError).toBe(true)
  expect((await call('save_draft_file', { ...file, expectedText: 'stale' })).result.isError).toBe(true)
  expect(
    (await call('export_draft', { ...args, fileName: file.fileName })).result.structuredContent.record,
  ).toBe(file.text)
  expect((await call('export_draft', { ...args, fileName: '../hidden.tex' })).result.isError).toBe(true)
  close()
  expect((await call('export_draft', args)).error).toBeDefined()
})

test('保存冲突须报告错误，不重试或继续写入', async () => {
  const { call, p, store } = await fixture({ write: true }, false)
  const args = { projectId: p.id, text: '工作区草稿' }
  expect((await call('save_note', args)).result.isError).toBe(true)
  expect(store.get().status).toBe('conflict')
  const original = store.get().data
  expect((await call('save_note', args)).result.isError).toBe(true)
  expect(store.get().data).toBe(original)
})

test('MCP 调用创建可编辑图形并按权限拒绝跨项目、只读和未确认的操作', async () => {
  const { call, p, hidden, store } = await fixture({ write: true })
  const projectId = p.id
  const diagram = { projectId, title: '核心图', nodes: ['输入', '输出'], edges: [{ from: 1, to: 2 }] }
  const { plotId } = (await call('create_diagram', diagram)).result.structuredContent
  expect(plotId).toBeTruthy()
  expect(
    (await call('edit_diagram', { projectId, plotId, changes: [{ node: 1, label: '查询' }] })).result.isError,
  ).toBeUndefined()
  expect(
    (await call('create_mindmap', { projectId, title: '任务', nodes: [{ parent: 0, topic: '预测' }] })).result
      .structuredContent.mindMapId,
  ).toBeTruthy()
  expect((await call('create_diagram', { ...diagram, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('generate_slides', { projectId })).result.structuredContent.status).toBe('cancelled')
  expect(currentProject(store.get().data!).plots?.[0]).toMatchObject({
    nodes: [{ label: '查询' }, { label: '输出' }],
  })
  const raise = { projectId, plotId, transform: { action: 'front', nodes: [1] } }
  expect((await call('edit_diagram', raise)).result.structuredContent).toMatchObject({ plotId })
  expect(currentProject(store.get().data!).plots?.[0]).toMatchObject({
    nodes: [{ label: '输出' }, { label: '查询' }],
  })
  expect((await call('edit_diagram', { ...raise, projectId: hidden.id })).result.isError).toBe(true)
  const readOnly = await fixture()
  expect((await readOnly.call('create_diagram', { ...diagram, projectId: readOnly.p.id })).error?.code).toBe(
    -32602,
  )
})

test('能力筛选只列出获授权工具，检索当前会话和进度须有私密记录权限', async () => {
  const limited = await fixture()
  const found = await limited.call('find_actions', { query: '笔记' })
  expect(JSON.stringify(found)).toContain('vell_list_notes')
  expect(JSON.stringify(found)).not.toContain('vell_save_note')
  for (const tool of ['search_history', 'task_progress']) {
    expect((await limited.call(tool, { projectId: limited.p.id })).error?.code).toBe(-32602)
  }
  const { p, store, call, hidden, close } = await fixture({ privateRecords: true })
  store.editProject(p.id, (d) => {
    d.messages.push(
      { id: 'a', sessionId: d.sessionId, question: 'xERTE', answer: '可见' },
      { id: 'b', sessionId: d.sessionId, question: 'xERTE', answer: '仅本轮', excludeFromHistory: true },
      { id: 'c', sessionId: 'elsewhere', question: 'xERTE', answer: '旧会话' },
    )
  })
  const match = await call('search_history', { projectId: p.id, query: 'xerte' })
  expect(match.result.structuredContent.total).toBe(1)
  expect(JSON.stringify(match)).not.toMatch(/仅本轮|旧会话/)
  expect((await call('task_progress', { projectId: p.id })).result.structuredContent.total).toBe(1)
  store.editProject(p.id, (d) => {
    const attachment = {
      question: 'xERTE',
      answer: '机密内容',
      materialLabels: ['私有.tex', '文献.pdf', '出处.bib'],
      coverage: { total: 3, pages: [1], partial: [0], order: [1, 0, 2] },
      excludeFromHistory: true,
    }
    d.messages.push(
      { ...attachment, id: 'd', sessionId: d.sessionId },
      { ...attachment, id: 'e', sessionId: 'elsewhere' },
    )
  })
  expect(JSON.stringify(await call('find_actions', { query: '阅读进度' }))).toContain('vell_task_progress')
  const progress = (await call('task_progress', { projectId: p.id })).result.structuredContent
  expect(progress.total).toBe(2)
  expect(progress.items).toEqual([
    {
      turn: 3,
      resumable: false,
      status: 'complete',
      reading: { total: 3, complete: 1, partial: 1, unread: 1 },
    },
    expect.objectContaining({ turn: 1 }),
  ])
  expect(JSON.stringify(progress)).not.toMatch(/xERTE|机密内容|私有|\.pdf|\.bib/)
  expect((await call('task_progress', { projectId: hidden.id })).result.isError).toBe(true)
  expect(
    (await call('search_history', { projectId: p.id, query: 'xerte' })).result.structuredContent.total,
  ).toBe(1)
  expect((await call('search_history', { projectId: hidden.id, query: 'xerte' })).result.isError).toBe(true)
  close()
  expect((await call('task_progress', { projectId: p.id })).error?.code).toBe(-32000)
})

test('MCP 私密只读授权可逐次确认查阅本会话的记忆引用，普通进度仍只提供统计', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const limited = await fixture({ write: true })
  expect(JSON.stringify(await limited.send('tools/list'))).not.toContain('vell_turn_memories')
  expect((await limited.call('turn_memories', { projectId: limited.p.id })).error?.code).toBe(-32602)
  const { p, store, call, send, hidden, close } = await fixture({ privateRecords: true })
  const projectId = p.id
  expect((await send('tools/list')).result.tools).toContainEqual(
    expect.objectContaining({
      name: 'vell_turn_memories',
      annotations: expect.objectContaining({ readOnlyHint: true }),
    }),
  )
  expect(JSON.stringify(await call('find_actions', { query: '记忆' }))).toContain('vell_turn_memories')
  store.editProject(projectId, (d) => {
    d.assistantMemories = [
      { id: 'valid', text: '私有正文', updated: 1 },
      {
        id: 'stale', text: '私有待核对', updated: 2,
        origin: { kind: 'note', id: 'missing', version: 'old' },
      },
    ]
    const row = { sessionId: d.sessionId, question: '私有问题', answer: '私有回答', excludeFromHistory: true }
    d.messages = [
      { ...row, id: 'earlier', memoryRefs: [{ id: 'stale', updated: 2 }, { id: 'removed', updated: 3 }] },
      {
        ...row,
        id: 'target',
        materialLabels: ['私有记忆', '私有附件'],
        coverage: { order: [1, 0], total: 2, pages: [1] },
        materialMemoryRefs: [{ index: 0, id: 'valid', updated: 1 }],
      },
      { ...row, id: 'hidden', sessionId: 'elsewhere', memoryRefs: [{ id: 'valid', updated: 1 }] },
      { ...row, id: 'draft', unsent: true },
    ]
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const review = vi.fn(() => true)
  const stop = subscribe(() => {
    const pending = snapshot()
    if (pending) pending.respond(review())
  })
  const lookup = (args: Args = {}) => call('turn_memories', { projectId, ...args })
  try {
    for (const invalid of [{ projectId: hidden.id }, { turn: 0 }, { turn: 1.5 }, { sessionId: 'elsewhere' }])
      expect((await lookup(invalid)).result.isError).toBe(true)
    const progress = (await call('task_progress', { projectId })).result.structuredContent
    expect(progress.items).toEqual([
      {
        turn: 2, resumable: false, status: 'complete',
        reading: { total: 2, complete: 1, partial: 0, unread: 1 },
      },
    ])
    expect(review).not.toHaveBeenCalled()
    review.mockReturnValueOnce(false)
    const cancelled = await lookup()
    expect(cancelled.result.structuredContent).toMatchObject({ status: 'cancelled' })
    expect(JSON.stringify(cancelled)).not.toMatch(/valid|私有|memoryId|items/)
    expect((await lookup()).result.structuredContent).toEqual({
      turn: 2, total: 1, nextOffset: null,
      items: [{ kind: 'manual', status: 'current', memoryId: 'valid' }],
    })
    expect((await lookup({ turn: 1 })).result.structuredContent).toEqual({
      turn: 1, total: 2, nextOffset: null,
      items: [{ kind: 'automatic', status: 'review' }, { kind: 'automatic', status: 'changed' }],
    })
    expect(review).toHaveBeenCalledTimes(3)
    expect((await lookup({ turn: 3 })).result.isError).toBe(true)
    review.mockImplementationOnce(() => {
      store.editProject(projectId, (d) => {
        delete d.messages[1].materialMemoryRefs
      })
      return true
    })
    expect((await lookup({ turn: 2 })).result.isError).toBe(true)
    review.mockImplementationOnce(() => {
      store.editProject(projectId, (d) => {
        d.sessionId = 'elsewhere'
      })
      return true
    })
    expect((await lookup({ turn: 1 })).result.isError).toBe(true)
    review.mockImplementationOnce(() => {
      close()
      return true
    })
    const revoked = await lookup()
    expect(revoked.error?.code).toBe(-32000)
    expect(JSON.stringify(revoked)).not.toMatch(/valid|私有|memoryId/)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('恢复进度需要写入和对话授权，取消不恢复，确认仅准备任务且不返回问题', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot, registerLauncher } = await import('../actions/approval')
  const rejected = await fixture({ write: true })
  expect((await rejected.call('resume_task', { projectId: rejected.p.id, turn: 1 })).error?.code).toBe(-32602)
  const { store, p, call, hidden } = await fixture({ write: true, privateRecords: true })
  store.editProject(p.id, (d) =>
    d.messages.push({
      id: 'source',
      sessionId: d.sessionId,
      question: '隐藏的问题',
      answer: '',
      error: '中断',
      excludeFromHistory: true,
      receipts: [
        { action: 'vell_save_note', label: '保存笔记', time: 1, status: 'saved', key: '9'.repeat(64) },
      ],
    }),
  )
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let accept = false
  const stop = subscribe(() => snapshot()?.respond(accept))
  const open = vi.fn()
  const unregister = registerLauncher(open)
  try {
    const args = { projectId: p.id, turn: 1 }
    expect((await call('resume_task', { ...args, projectId: hidden.id })).result.isError).toBe(true)
    expect((await call('resume_task', args)).result.structuredContent.status).toBe('cancelled')
    expect(open).not.toHaveBeenCalled()
    accept = true
    const result = await call('resume_task', args)
    expect(result.result.structuredContent.status).toBe('interactive')
    expect(JSON.stringify(result)).not.toContain('隐藏的问题')
    expect(open).toHaveBeenCalledWith({ projectId: p.id, id: 'resume-task', messageId: 'source' })
    expect((await call('resume_task', { ...args, turn: 2 })).result.isError).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
  } finally {
    unregister()
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 在授权范围内按参考坐标建图，回传对象数量，错误整批回滚', async () => {
  const { store, p, hidden, call, close } = await fixture({ write: true })
  const args = {
    projectId: p.id,
    title: '分区图',
    width: 2000,
    height: 1100,
    drawing:
      'B 10 10 1900 1000 10 234567 ffffff\nT 600 500 40 111111 b 示意图\nDA 666666 4 300 300 600 300 600 400',
  }
  const readOnly = await fixture()
  expect((await readOnly.call('draw_diagram', { ...args, projectId: readOnly.p.id })).error).toBeDefined()
  expect((await call('draw_diagram', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect(
    (await call('draw_diagram', { ...args, drawing: args.drawing + '\nI script 1 2 4 5 ffffff' })).result
      .isError,
  ).toBe(true)
  expect(currentProject(store.get().data!).plots).toBeUndefined()
  const output = (await call('draw_diagram', args)).result.structuredContent
  expect(output).toMatchObject({ nodeCount: 2, edgeCount: 1 })
  expect(
    (
      await call('edit_diagram', {
        projectId: p.id,
        plotId: output.plotId,
        changes: [
          { node: 2, label: '更新标题' },
          { edge: 1, label: '融合' },
        ],
      })
    ).result.isError,
  ).not.toBe(true)
  await store.init()
  expect(currentProject(store.get().data!).plots).toMatchObject([
    {
      height: 550,
      nodes: [{ graphic: { kind: 'panel' } }, { label: '更新标题' }],
      edges: [{ label: '融合', waypoints: [[300, 150]] }],
    },
  ])
  close()
  expect((await call('draw_diagram', args)).error).toBeDefined()
  expect(currentProject(store.get().data!).plots).toHaveLength(1)
})

test('MCP 可以读出上级分组、修改原生组件并保留连线，越权及无效引用不写入', async () => {
  const { store, p, hidden, call, close } = await fixture({ write: true })
  const args = {
    projectId: p.id,
    title: '层次',
    width: 800,
    height: 500,
    drawing: [
      'G encoder 10 10 390 360 6 112244 ffffff',
      'N a 100 130 180 70 6 112244 ffeedd 22 001122 r Feature',
      'T @out 580 165 22 223344 r Scores',
      'E a.R out.L 223344 2',
    ].join('\n'),
  }
  expect((await call('draw_diagram', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect(
    (await call('draw_diagram', { ...args, drawing: args.drawing + '\nE a.R foreign.T 223344 2' })).result
      .isError,
  ).toBe(true)
  const { plotId } = (await call('draw_diagram', args)).result.structuredContent
  const target = { projectId: p.id, plotId }
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  expect((await call('list_visuals', target)).result.structuredContent).toEqual({ status: 'cancelled' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const stop = subscribe(() => snapshot()?.respond(true))
  try {
    const read = async () => (await call('list_visuals', target)).result.structuredContent.items
    expect(await read()).toMatchObject([
      {
        nodes: [{ section: 'encoder' }, { parent: 1, shape: 'box', label: 'Feature' }, { shape: 'text' }],
        edges: [{ from: 2, to: 3, start: 'right', end: 'left' }],
      },
    ])
    await call('edit_diagram', {
      ...target,
      changes: [{ node: 2, label: 'Vector' }],
      transform: { action: 'move', nodes: [1], dx: 30, dy: 10 },
    })
    await store.init()
    expect(await read()).toMatchObject([
      {
        nodes: [{ x: 40 }, { label: 'Vector', parent: 1, x: 130, y: 140 }, { label: 'Scores' }],
        edges: [{ from: 2, to: 3 }],
      },
    ])
  } finally {
    stop()
    vi.unstubAllGlobals()
    close()
  }
})

test('MCP 设置画布宽高独立于印刷尺寸，拒绝裁切、越权及取消后的改动', async () => {
  const { store, p, hidden, call, close } = await fixture({ write: true })
  const projectId = p.id
  const created = await call('create_diagram', {
    projectId,
    title: '竖版',
    nodes: ['甲', '乙'],
    edges: [{ from: 1, to: 2 }],
    canvasWidth: 1200,
    height: 1600,
  })
  const { plotId } = created.result.structuredContent
  expect(created.result.structuredContent).toMatchObject({ canvasWidth: 1200, height: 1600 })
  const resize = { projectId, plotId, canvasWidth: 1660, height: 950, width: 85 }
  expect((await call('edit_diagram', resize)).result.structuredContent).toMatchObject({
    canvasWidth: 1660,
    height: 950,
    widthMm: 85,
  })
  expect((await call('edit_diagram', { ...resize, canvasWidth: 100 })).result.isError).toBe(true)
  expect((await call('edit_diagram', { ...resize, projectId: hidden.id })).result.isError).toBe(true)
  expect(
    (await call('export_visual', { projectId, plotId, format: 'png_canvas' })).result.structuredContent
      .status,
  ).toBe('cancelled')
  close()
  expect((await call('edit_diagram', { ...resize, height: 1200 })).error).toBeDefined()
  await store.init()
  expect(currentProject(store.get().data!).plots?.[0]).toMatchObject({
    canvasWidth: 1660,
    height: 950,
    width: 85,
  })
})

test('多光标绘制和回放仅在授权项目本机确认后执行，缺少确认界面时返回取消', async () => {
  const read = await fixture()
  const args = {
    projectId: read.p.id,
    cursors: 2,
    title: '两路',
    nodes: ['输入', '输出'],
    edges: [{ from: 1, to: 2 }],
  }
  expect((await read.call('create_diagram', args)).error?.code).toBe(-32602)
  expect((await read.call('replay_diagram', { projectId: read.p.id, plotId: 'outside' })).error?.code).toBe(
    -32602,
  )
  const { p, store, hidden, call } = await fixture({ write: true })
  expect((await call('create_diagram', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('create_diagram', { ...args, projectId: p.id })).result.structuredContent).toEqual({
    status: 'cancelled',
  })
  expect(currentProject(store.get().data!).plots ?? []).toHaveLength(0)
})

test('MCP 长记忆预览保留对应设置，仅返回约定字段', async () => {
  const { p, call, store } = await fixture({ privateRecords: true })
  store.editProject(p.id, (current) => {
    current.assistantMemories = [
      { id: 'a', updated: 1, recall: 'always', paused: true, text: '第一条' },
      {
        id: 'b', updated: 2, scope: 'pdf', text: '"'.repeat(8200),
        origin: { kind: 'note', id: 'note', version: '0000000000000000' },
      },
    ]
    Object.assign(current.assistantMemories[1], { internal: '非公开字段' })
  })
  const result = (await call('list_memories', { projectId: p.id, offset: 1 })).result.structuredContent
  expect(result.items).toMatchObject([
    { id: 'b', updated: 2, scope: 'pdf', recall: 'manual', paused: false, truncated: true },
  ])
  const review = (await call('list_memories', { projectId: p.id, reviewOnly: true })).result.structuredContent
  expect(review).toMatchObject({
    total: 1, items: [{ id: 'b', sourceStatus: 'changed', noteId: 'note', truncated: true }],
  })
  expect(review).not.toHaveProperty('items.0.index')
  expect(JSON.stringify(review)).not.toMatch(/非公开字段|第一条|可见的摘录|0000000000000000/)
  const record = await call('get_record', { projectId: p.id, collection: 'memories', id: 'b' })
  expect(record.result.structuredContent).toMatchObject({ record: { id: 'b', scope: 'pdf' } })
  expect(JSON.stringify(record.result)).not.toContain('非公开字段')
})

test('MCP 按当前模块核对记忆数值分歧，暂停、恢复和更正后重新判断自动匹配', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const denied = await fixture({ write: true })
  const review = { reviewOnly: true }
  expect((await denied.call('list_memories', { projectId: denied.p.id, ...review })).error?.code).toBe(-32602)
  const { p, hidden, call, store } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  expect((await call('list_memories', { projectId: hidden.id, ...review })).result.isError).toBe(true)
  const list = async (args: Args = {}) =>
    (await call('list_memories', { projectId, ...args })).result.structuredContent
  const question = { forQuestion: 'R28 的 MRR 是多少？' }
  const save = async (text: string, args: Args = {}) =>
    (await call('save_memory', { projectId, recall: 'relevant', text, ...args })).result.structuredContent
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let approve = true
  const stop = subscribe(() => snapshot()?.respond(approve))
  try {
    store.editProject(projectId, (current) => {
      current.view = 'notes'
    })
    const first = await save('R28 实测 MRR 为 0.347。')
    const second = await save('R28 MRR=0.821', { scope: 'write' })
    expect(first).toMatchObject({ status: 'saved', recall: 'relevant' })
    expect(second).toMatchObject({ status: 'saved', recall: 'relevant', scope: 'write' })
    const onlyFirst = { total: 1, items: [{ id: first.memoryId, paused: false }] }
    expect(await list(review)).toMatchObject({ total: 0 })
    expect(await list(question)).toMatchObject(onlyFirst)
    store.editProject(projectId, (current) => {
      current.view = 'write'
    })
    const flagged = [first, second].map(({ memoryId, updated }) =>
      expect.objectContaining({ id: memoryId, updated, paused: false, conflictingMetrics: ['MRR'] }),
    )
    expect(await list()).toMatchObject({ total: 2, items: expect.arrayContaining(flagged) })
    const page1 = await list({ ...review, limit: 1 })
    expect(page1).toMatchObject({ total: 2, nextOffset: 1 })
    const page2 = await list({ ...review, limit: 1, offset: page1.nextOffset })
    expect([page1.items, page2.items].flat()).toEqual(expect.arrayContaining(flagged))
    expect(await list(question)).toMatchObject({ total: 0, items: [] })
    const target = { projectId, memoryId: second.memoryId, expectedUpdated: second.updated }
    const pause = async (paused: boolean) =>
      (await call('set_memory_pause', { ...target, paused })).result.structuredContent
    approve = false
    expect(await pause(true)).toMatchObject({ status: 'cancelled' })
    expect(await list(review)).toMatchObject({ total: 2, items: expect.arrayContaining(flagged) })
    approve = true
    expect(await pause(true)).toMatchObject({ status: 'saved', paused: true })
    expect(await list(review)).toMatchObject({ total: 0 })
    expect(await list(question)).toMatchObject(onlyFirst)
    expect(await pause(false)).toMatchObject({ status: 'saved', paused: false })
    expect(await list(review)).toMatchObject({ total: 2, items: expect.arrayContaining(flagged) })
    expect(await list(question)).toMatchObject({ total: 0 })
    expect(await save('R28 MRR=0.347', target)).toMatchObject({ status: 'saved', memoryId: second.memoryId })
    expect(await list(review)).toMatchObject({ total: 0 })
    expect(await list(question)).toMatchObject({ total: 2 })
    expect(JSON.stringify(await list())).not.toMatch(/0\.821|conflictingMetrics/)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 可限定记忆触发短语，未共享、只读、跨项目、取消和非法输入不写入，清空后恢复正文匹配', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { p, hidden, call, store, send } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const triggers = ['制图规范', 'figure legend']
  const text = '图例放到下方。'
  const input = { projectId, text, recall: 'relevant', triggers }
  const list = async (forQuestion: string) =>
    (await call('list_memories', { projectId, forQuestion })).result.structuredContent
  const tools = (await send('tools/list')).result.tools
  expect(tools.find((t) => t.name === 'vell_save_memory')).toMatchObject({
    inputSchema: { properties: { triggers: { type: 'array', minItems: 0, maxItems: 8 } } },
  })
  const found = (await call('find_actions', { query: '触发短语' })).result.structuredContent
  expect(found.actions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'vell_save_memory' }),
      expect.objectContaining({ name: 'vell_list_memories' }),
    ]),
  )
  for (const client of [await fixture({ write: true }), await fixture({ privateRecords: true })])
    expect((await client.call('save_memory', { ...input, projectId: client.p.id })).error?.code).toBe(-32602)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let approved = false
  const reviews: [string, string][][] = []
  let editDuringApproval = false
  const stop = subscribe(() => {
    const pending = snapshot()
    if (!pending) return
    reviews.push(pending.fields)
    if (editDuringApproval)
      store.editProject(projectId, (live) => {
        live.assistantMemories![0].triggers = ['校样核对']
      })
    pending.respond(approved)
  })
  try {
    for (const invalid of [
      { projectId: hidden.id },
      { recall: 'manual' },
      { recall: 'always' },
      { triggers: [' '] },
      { triggers: [23] },
      { triggers: null },
      { triggers: ['密码：fixture'] },
      { triggers: ['图例', '图例'] },
      { triggers: ['x'.repeat(81)] },
      { triggers: Array.from({ length: 9 }, (_, i) => '图例' + i) },
    ]) {
      const response = await call('save_memory', { ...input, ...invalid })
      expect(response.result.isError).toBe(true)
    }
    expect(reviews).toHaveLength(0)
    const cancelled = (await call('save_memory', input)).result.structuredContent
    expect(cancelled).toEqual({ status: 'cancelled' })
    expect(reviews[0]).toContainEqual(['触发短语', triggers.join('\n')])
    expect(currentProject(store.get().data!).assistantMemories).toBeUndefined()
    approved = true
    const saved = (await call('save_memory', input)).result.structuredContent
    expect(saved).toMatchObject({ status: 'saved', triggers })
    const { memoryId, updated } = saved
    const detail = await call('get_record', { projectId, collection: 'memories', id: memoryId })
    expect(detail.result.structuredContent).toMatchObject({ record: { text, triggers } })
    expect((await list('图例')).total).toBe(0)
    const hit = await list('请按制图规范修改')
    expect(hit.items).toMatchObject([{ id: memoryId, text }])
    expect(JSON.stringify(hit)).not.toMatch(/triggers|figure legend/)
    expect((await list('figure legends')).total).toBe(0)
    expect((await list('FIGURE LEGEND')).total).toBe(1)
    const target = { projectId, text, memoryId, expectedUpdated: updated }
    expect((await call('save_memory', target)).result.structuredContent).toMatchObject({
      unchanged: true,
      triggers,
    })
    const clear = (await call('save_memory', { ...target, triggers: [] })).result.structuredContent
    expect(clear).toMatchObject({ unchanged: false, status: 'saved' })
    expect(reviews.at(-1)).toContainEqual(['触发短语', '恢复按正文匹配'])
    expect((await list('图例')).total).toBe(1)
    expect((await list('制图规范')).total).toBe(0)
    expect((await call('save_memory', { ...target, triggers })).result.isError).toBe(true)
    expect(currentProject(store.get().data!).assistantMemories![0]).not.toHaveProperty('triggers')
    editDuringApproval = true
    const race = await call('save_memory', { ...target, expectedUpdated: clear.updated, triggers })
    expect(race.result.isError).toBe(true)
    expect(currentProject(store.get().data!).assistantMemories![0].triggers).toEqual(['校样核对'])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 记忆的 PDF 选段只返回当前项目的文献与页码，原文变化或文献移除后不再提供定位', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { createPaper } = await import('../workspace/shared')
  const { call, p, store } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const paperId = 'd'.repeat(64)
  const page = 7
  const sourceQuote = '按时间划分'
  const quote = '测试集' + sourceQuote + '，保留尾部样本。'
  const start = quote.indexOf(sourceQuote)
  const source = { paperId, page, quote, start: 120, end: 120 + quote.length }
  store.editProject(projectId, (q) => {
    q.papers.push(createPaper(paperId, 'method.pdf', 42))
    q.notes[0].source = source
    q.notes[0].text += '\n' + quote
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const stop = subscribe(() => snapshot()?.respond(true))
  try {
    const input = { projectId, text: '评测遵循论文方案', noteId: 'note', sourceQuote }
    for (const invalid of [input, { ...input, sourceField: 'web' }, { ...input, sourceField: 'abstract' }])
      expect((await call('save_memory', invalid)).result.isError).toBe(true)
    const saved = (await call('save_memory', { ...input, sourceField: 'pdf' })).result.structuredContent
    const expected = {
      sourceStatus: 'current', noteId: 'note', paperId, page,
      sourceRange: { field: 'pdf', start, end: start + sourceQuote.length },
    }
    expect(saved).toMatchObject({ ...expected, status: 'saved', memoryId: expect.any(String) })
    const get = async () => (await call('get_record', {
      projectId, collection: 'memories', id: saved.memoryId,
    })).result.structuredContent.record
    const list = async () => (await call('list_memories', { projectId })).result.structuredContent
    const listed = await list()
    const record = await get()
    expect(listed.items).toMatchObject([{ id: saved.memoryId, ...expected }])
    expect(record).toMatchObject(expected)
    expect(JSON.stringify([saved, listed, record])).not.toMatch(/按时间划分|尾部样本|可见的摘录|method\.pdf/)
    store.editProject(projectId, (q) => {
      q.papers = []
    })
    expect(await get()).not.toHaveProperty('paperId')
    expect(await list()).not.toHaveProperty('items.0.page')
    store.editProject(projectId, (q) => {
      q.papers.push(createPaper(paperId, 'method.pdf', 42))
      q.notes[0].source = { ...source, page: page + 1 }
    })
    const stale = await get()
    expect(stale).toMatchObject({ sourceStatus: 'changed', noteId: 'note' })
    for (const key of ['page', 'paperId', 'sourceRange']) expect(stale).not.toHaveProperty(key)
    const body = (await call('save_memory', {
      projectId, text: '仅关联笔记正文', noteId: 'note', sourceQuote: '可见的摘录',
    })).result.structuredContent
    expect(body).toMatchObject({ status: 'saved', sourceRange: { field: 'text' } })
    for (const key of ['page', 'paperId']) expect(body).not.toHaveProperty(key)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 按笔记定位 PDF 原文需写权限和确认，取消或同页锚点变化时保持阅读位置', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { createPaper } = await import('../workspace/shared')
  const papers = await import('./papers')
  const { p, store, call, send, hidden } = await fixture({ write: true })
  const readonly = await fixture({ privateRecords: true })
  const projectId = p.id
  const paperId = 'e'.repeat(64)
  const other = 'f'.repeat(64)
  const page = 4
  const quote = '只在本机核对的原文'
  const source = { paperId, page, quote, start: 12, end: 12 + quote.length }
  const target = { projectId, view: 'pdf', paperId, page, noteId: 'note' }
  const live = () => currentProject(store.get().data!)
  store.editProject(projectId, (q) => {
    q.papers.push(createPaper(paperId, 'method.pdf', 42), createPaper(other, 'other.pdf', 12))
    q.notes[0].source = source
    q.notes.push({ id: 'plain', text: '没有原文的笔记', modified: 1 })
  })
  expect((await send('tools/list')).result.tools.find((t) => t.name === 'vell_open')).toMatchObject({
    inputSchema: { properties: { noteId: { type: 'string' } } },
  })
  expect((await readonly.call('open', { ...target, projectId: readonly.p.id })).error?.code).toBe(-32602)
  expect((await call('list_memories', { projectId })).error?.code).toBe(-32602)
  expect((await call('get_record', { projectId, collection: 'memories', index: 0 })).result.isError).toBe(true)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const read = vi.spyOn(papers, 'pages').mockResolvedValue({
    paperId, total: 10, pages: [{ page, text: ' '.repeat(12) + quote + quote, lines: undefined }],
  })
  let decision: 'cancel' | 'change' | 'open' = 'cancel'
  let reviews = 0
  const stop = subscribe(() => {
    const pending = snapshot()
    if (!pending) return
    reviews++
    if (decision === 'change')
      store.editProject(projectId, (q) => {
        q.notes[0].source = { ...source, start: source.end, end: source.end + quote.length }
      })
    pending.respond(decision !== 'cancel')
  })
  try {
    for (const invalid of [
      { projectId: hidden.id }, { paperId: other }, { page: page + 1 }, { noteId: 'unknown' },
      { noteId: 'plain' }, { view: 'notes' }, { id: 'note' },
    ])
      expect((await call('open', { ...target, ...invalid })).result.isError).toBe(true)
    expect((await call('open', { projectId, view: 'pdf', paperId, noteId: 'note' })).result.isError).toBe(true)
    expect(reviews).toBe(0)
    expect((await call('open', target)).result.structuredContent).toEqual({ status: 'cancelled' })
    expect(reviews).toBe(1)
    expect(read).not.toHaveBeenCalled()
    expect(live().view).toBe(p.view)
    expect(live().history).toEqual(p.history)
    decision = 'change'
    const changed = await call('open', target)
    expect(changed.result.isError).toBe(true)
    expect(read).not.toHaveBeenCalled()
    expect(JSON.stringify(changed)).not.toContain(quote)
    expect(reviews).toBe(2)
    expect(live().view).toBe(p.view)
    expect(live().history).toEqual(p.history)
    const current = live().notes[0].source
    expect(current?.start).toBe(source.end)
    decision = 'open'
    const opened = await call('open', target)
    expect(opened.result.structuredContent).toMatchObject({
      view: 'pdf:' + paperId, status: 'opened', paperId, page, noteId: target.noteId,
    })
    expect(JSON.stringify(opened)).not.toContain(quote)
    expect(reviews).toBe(3)
    expect(live().focus).toEqual(current)
    expect(live().peek).toMatchObject({ paperId, page, focus: current })
    expect(live().returnTo).toBe(p.view)
    expect(live().history?.back.at(-1)?.tab).toBe(p.view)
    expect(read).toHaveBeenCalled()
  } finally {
    stop()
    read.mockRestore()
    vi.unstubAllGlobals()
  }
})

test('MCP 多份出处可发现并回查，拒绝跨项目、私有访问未授权、嵌套非法参数和确认时变动', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { call, p, hidden, store } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const note = { noteId: 'note', sourceQuote: '可见的摘录' }
  const trial = { runId: 'test-run', sourceQuote: '0.316' }
  const args = { projectId, text: 'TKG-42 基线结果', recall: 'relevant', sources: [note, trial] }
  store.editProject(projectId, (q) => {
    q.runs.push({
      id: trial.runId,
      name: 'R28',
      config: 'k=1',
      created: 1,
      result: 'MRR=0.316',
      log: '保密日志',
    })
  })
  store.editProject(hidden.id, (q) => {
    q.notes.push({ id: 'other', text: '隐藏', modified: 1 })
  })
  expect(JSON.stringify((await call('find_actions', { query: '多份出处' })).result)).toContain(
    'vell_save_memory',
  )
  for (const client of [await fixture({ write: true }), await fixture({ privateRecords: true })])
    expect((await client.call('save_memory', { ...args, projectId: client.p.id })).error?.code).toBe(-32602)
  for (const invalid of [
    { projectId: hidden.id },
    { sources: [note, { noteId: 'other' }] },
    { sources: [note, { ...trial, projectId: hidden.id }] },
    { sources: [note, { ...trial, sourceQuote: '保密日志' }] },
    { sources: [note, { ...trial, sourceQuote: '0.31' }] },
    { sources: [note, note] },
    { noteId: note.noteId },
  ])
    expect((await call('save_memory', { ...args, ...invalid })).result.isError).toBe(true)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let answer: 'cancel' | 'change' | 'approve' = 'cancel'
  let review = ''
  const stop = subscribe(() => {
    const pending = snapshot()
    if (!pending) return
    review = JSON.stringify(pending.fields)
    if (answer === 'change')
      store.editProject(projectId, (q) => {
        q.runs[0].config = 'k=2'
      })
    pending.respond(answer !== 'cancel')
  })
  try {
    expect((await call('save_memory', args)).result.structuredContent.status).toBe('cancelled')
    expect(review).toMatch(/关联出处 1.*可见的摘录.*关联出处 2.*0\.316/)
    expect(review).not.toContain('保密日志')
    answer = 'change'
    expect((await call('save_memory', args)).result.isError).toBe(true)
    expect(currentProject(store.get().data!).assistantMemories).toBeUndefined()
    answer = 'approve'
    const saved = (await call('save_memory', args)).result.structuredContent
    const refs = [
      { noteId: 'note', sourceRange: { field: 'text' } },
      { runId: trial.runId, sourceRange: { field: 'result' } },
    ]
    expect(saved).toMatchObject({ status: 'saved', sourceStatus: 'current', sources: refs })
    expect(JSON.stringify(saved)).not.toMatch(/可见的摘录|0\.316|保密日志|version/)
    const lookup = async (query: Args) =>
      (await call('list_memories', { projectId, ...query })).result.structuredContent
    expect((await lookup({ forQuestion: 'TKG-42 基线' })).items).toMatchObject([
      { id: saved.memoryId, sources: refs },
    ])
    expect((await lookup({ forQuestion: 'TKG-420 基线' })).total).toBe(0)
    expect((await lookup({ forQuestion: '篮球比赛的最终结果是什么？' })).total).toBe(0)
    expect((await lookup({ forQuestion: '结果' })).total).toBe(1)
    for (const item of saved.sources as Args[]) {
      const collection = item.noteId ? 'notes' : 'runs'
      const id = item.noteId ?? item.runId
      expect(
        (await call('get_record', { projectId, collection, id })).result.structuredContent,
      ).toMatchObject({ record: { id } })
    }
    store.editProject(projectId, (q) => {
      q.runs = []
    })
    expect((await lookup({ forQuestion: 'TKG-42' })).total).toBe(0)
    expect((await lookup({ reviewOnly: true })).items).toMatchObject([
      { sourceStatus: 'missing', sources: [{ sourceStatus: 'current' }, { sourceStatus: 'missing' }] },
    ])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 拒绝截断记忆选段中的编号，不泄露原文，完整选段仍可取消和确认', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { call, p, store } = await fixture({ write: true, privateRecords: true })
  store.editProject(p.id, (q) => {
    q.notes[0].text = '依据 R280。未摘录正文。'
    q.runs.push({ id: 'r', name: '基线', result: 'TKG-42_A 结果已确认。', created: 1, config: '', log: '' })
  })
  const note = { noteId: 'note', sourceQuote: '依据 R280' }
  const trial = { runId: 'r', sourceQuote: 'TKG-42_A 结果' }
  const args = { projectId: p.id, text: '沿用基线协议', sources: [note, trial] }
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const reviews = vi.fn(() => true).mockReturnValueOnce(false)
  const stop = subscribe(() => snapshot()?.respond(reviews()))
  try {
    const shortNote = { ...note, sourceQuote: '依据 R28' }
    for (const input of [
      shortNote,
      { sources: [shortNote, trial] },
      { sources: [note, { ...trial, sourceQuote: 'TKG-42' }] },
      { sources: [note, { ...trial, sourceQuote: 'KG-42_A 结果' }] },
    ]) {
      const { result } = await call('save_memory', { projectId: p.id, text: args.text, ...input })
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toContain('完整的编号')
      expect(JSON.stringify(result)).not.toMatch(/R280|TKG-42_A|未摘录正文/)
    }
    expect(reviews).not.toHaveBeenCalled()
    expect((await call('save_memory', args)).result.structuredContent.status).toBe('cancelled')
    expect(currentProject(store.get().data!).assistantMemories).toBeUndefined()
    const saved = (await call('save_memory', args)).result.structuredContent
    expect(saved.status).toBe('saved')
    expect(saved.sources).toHaveLength(2)
    const before = structuredClone(currentProject(store.get().data!).assistantMemories)
    expect(before).toHaveLength(1)
    const change = await call('save_memory', {
      projectId: p.id,
      memoryId: saved.memoryId,
      expectedUpdated: saved.updated,
      text: '变更基线协议',
      sources: [shortNote, trial],
    })
    expect(change.result.isError).toBe(true)
    expect(change.result.content[0].text).toContain('完整的编号')
    expect(reviews).toHaveBeenCalledTimes(2)
    expect(currentProject(store.get().data!).assistantMemories).toEqual(before)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 关联实测实验，核对审批期间版本，支持禁止访问、取消、重审和解除关联', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const denied = await fixture({ write: true })
  expect(
    (await denied.call('save_memory', { projectId: denied.p.id, text: 'X', noteId: 'note' })).error?.code,
  ).toBe(-32602)
  const { call, p, hidden, store } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const runId = 'test-run'
  const args = { projectId, runId, text: '确定实验方案', recall: 'always' }
  store.editProject(projectId, (q) => {
    q.runs.push({ id: runId, name: '基线', config: 'K=1', result: 'MRR=0.316', log: '保密日志', created: 1 })
  })
  const discovery = await call('find_actions', { query: '记忆出处' })
  expect(JSON.stringify(discovery.result)).toContain('vell_save_memory')
  expect((await call('save_memory', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, runId: 'other' })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, noteId: 'note' })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, sourceQuote: '保密日志' })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, sourceQuote: 'K=1' })).result.isError).toBe(true)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let accept = false
  let change = false
  let review = ''
  const editResult = (value: string) =>
    store.editProject(projectId, (q) => {
      q.runs[0].result = value
    })
  const stop = subscribe(() => {
    const pending = snapshot()
    if (!pending) return
    review = JSON.stringify(pending.fields)
    if (change) editResult('MRR=0.300')
    pending.respond(accept)
  })
  try {
    const pinned = { ...args, sourceQuote: 'MRR=0.316' }
    expect((await call('save_memory', pinned)).result.structuredContent.status).toBe('cancelled')
    expect(review).toContain('实测原文')
    expect(review).toContain('MRR=0.316')
    expect(review).not.toContain('保密日志')
    accept = true
    change = true
    expect((await call('save_memory', pinned)).result.isError).toBe(true)
    expect(currentProject(store.get().data!).assistantMemories).toBeUndefined()
    change = false
    expect((await call('save_memory', pinned)).result.isError).toBe(true)
    const saved = (await call('save_memory', { ...args, sourceQuote: '0.300' })).result.structuredContent
    expect(saved).toMatchObject({ status: 'saved', runId, sourceStatus: 'current',
      sourceRange: { field: 'result', start: 4, end: 9 } })
    const read = async (query = {}) =>
      (await call('list_memories', { projectId, ...query })).result.structuredContent
    const listed = await read({ forQuestion: '继续' })
    expect(listed.items).toMatchObject([{ id: saved.memoryId, sourceStatus: 'current', runId }])
    expect(JSON.stringify(listed)).not.toMatch(/保密日志|MRR|version/)
    const id = (listed.items as Args[])[0].runId
    expect(
      (await call('get_record', { projectId, collection: 'runs', id })).result.structuredContent,
    ).toMatchObject({ record: { result: 'MRR=0.300' } })
    editResult('MRR=0.312')
    const stale = await read({ reviewOnly: true })
    expect(stale.items).toMatchObject([{ sourceStatus: 'changed', runId }])
    expect(stale).not.toHaveProperty('items.0.sourceRange')
    expect((await read({ forQuestion: '继续' })).total).toBe(0)
    expect((await read()).items).toMatchObject([{ sourceStatus: 'changed', runId }])
    const update = { ...args, memoryId: saved.memoryId, expectedUpdated: saved.updated, sourceQuote: '0.312' }
    const checked = (await call('save_memory', update)).result.structuredContent
    expect(checked).toMatchObject({ sourceStatus: 'current', unchanged: false })
    expect(checked.updated).not.toBe(saved.updated)
    expect((await read({ reviewOnly: true })).total).toBe(0)
    const detach = { projectId, memoryId: saved.memoryId, text: args.text, unlinkSource: true }
    expect((await call('save_memory', { ...detach, expectedUpdated: saved.updated })).result.isError).toBe(
      true,
    )
    expect(
      (await call('save_memory', { ...detach, expectedUpdated: checked.updated })).result.structuredContent,
    ).toMatchObject({ status: 'saved', unchanged: false })
    expect((await read()).items).not.toMatchObject([{ runId }])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 记忆读写需要私有记录授权，拒绝其他项目和只读写入，逐次确认后回传结果', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const denied = await fixture({ write: true })
  const readonly = await fixture({ privateRecords: true })
  for (const op of ['save_memory', 'delete_memory', 'set_memory_pause']) {
    for (const f of [denied, readonly])
      expect((await f.call(op, { projectId: f.p.id, text: '未授权' })).error?.code).toBe(-32602)
  }
  expect((await denied.call('list_memories', { projectId: denied.p.id })).error?.code).toBe(-32602)
  const { call, p, hidden, store } = await fixture({ write: true, privateRecords: true })
  const projectId = p.id
  const args = { projectId, text: '默认使用中文', recall: 'always', scope: 'notes' }
  expect((await call('save_memory', { ...args, projectId: hidden.id })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, recall: 'bad' })).result.isError).toBe(true)
  expect((await call('save_memory', { ...args, scope: 'pdf:abc' })).result.isError).toBe(true)
  const actions = await call('find_actions', { query: '长期记忆' })
  expect(JSON.stringify(actions.result)).toContain('vell_delete_memory')
  expect(JSON.stringify(actions.result)).toContain('vell_set_memory_pause')
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let accept = false
  let change = false
  let switchSession = false
  const stop = subscribe(() => {
    const pending = snapshot()
    if (!pending) return
    if (switchSession)
      store.editProject(p.id, (current) => {
        current.sessionId = 'next-session'
      })
    if (change)
      store.editProject(p.id, (current) => {
        current.assistantMemories![0].updated++
      })
    pending.respond(accept)
  })
  try {
    expect((await call('save_memory', args)).result.structuredContent.status).toBe('cancelled')
    expect(currentProject(store.get().data!).assistantMemories).toBeUndefined()
    accept = true
    const saved = (await call('save_memory', args)).result.structuredContent
    expect(saved).toMatchObject({ status: 'saved', recall: 'always', scope: 'notes' })
    const memoryId = saved.memoryId
    const pause = { projectId, memoryId, paused: true }
    expect((await call('set_memory_pause', { ...pause, projectId: hidden.id })).result.isError).toBe(true)
    expect((await call('set_memory_pause', { ...pause, paused: 'true' })).result.isError).toBe(true)
    switchSession = true
    expect((await call('set_memory_pause', pause)).result.isError).toBe(true)
    switchSession = false
    expect(currentProject(store.get().data!).assistantMemories?.[0].paused).toBeUndefined()
    expect((await call('set_memory_pause', pause)).result.structuredContent).toMatchObject({
      status: 'saved',
      paused: true,
      memoryId,
    })
    expect((await call('list_memories', { projectId })).result.structuredContent).toMatchObject({
      items: [{ id: memoryId, recall: 'always', scope: 'notes', paused: true }],
    })
    expect(
      (await call('save_memory', { projectId, memoryId, text: '文献引用', recall: 'relevant' })).result
        .structuredContent,
    ).toMatchObject({ recall: 'relevant', scope: 'notes' })
    accept = false
    expect((await call('delete_memory', { projectId, memoryId })).result.structuredContent.status).toBe(
      'cancelled',
    )
    change = accept = true
    expect((await call('delete_memory', { projectId, memoryId })).result.isError).toBe(true)
    change = false
    expect((await call('delete_memory', { projectId, memoryId })).result.structuredContent).toMatchObject({
      status: 'saved',
      deleted: true,
      memoryId,
    })
    expect((await call('list_memories', { projectId })).result.structuredContent.total).toBe(0)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 确认新增条目期间文献发生变化，不将未经确认的元数据写入书目', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { createPaper } = await import('../workspace/shared')
  const { p, call, store } = await fixture({ write: true })
  const paperId = 'a'.repeat(64)
  store.editProject(p.id, (project) => {
    project.papers.push({ ...createPaper(paperId, 'paper.pdf', 42), title: 'Study', year: '2023' })
    const d = project.drafts[0]
    d.blocks[0].text = '\\input{results}\n\\bibliography{refs}'
    d.texProject = {
      main: 'main.tex',
      files: [
        { name: 'results.tex', text: '实验结果。' },
        { name: 'refs.bib', text: '' },
      ],
    }
  })
  const draft = currentProject(store.get().data!).drafts[0]
  const args = {
    projectId: p.id,
    draftId: draft.id,
    paperId,
    fileName: 'results.tex',
    afterText: '实验结果',
    bibFile: 'refs.bib',
  }
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  const stop = subscribe(() => {
    const approval = snapshot()
    if (!approval) return
    store.editProject(p.id, (project) => {
      project.papers[0].title = 'Changed'
    })
    approval.respond(true)
  })
  try {
    const changed = await call('insert_tex_citation', args)
    expect(changed.result.isError).toBe(true)
    expect(changed.result.content[0].text).toContain('文献已变化')
    expect(currentProject(store.get().data!).drafts[0]).toEqual(draft)
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})

test('MCP 仅在已共享的私有记录中按当前模块匹配记忆，可分页并以原始编号续读', async () => {
  const denied = await fixture()
  const { p, hidden, call, store, close } = await fixture({ privateRecords: true })
  const args = { projectId: p.id, forQuestion: '英文缩写怎样写' }
  expect((await denied.call('list_memories', { ...args, projectId: denied.p.id })).error?.code).toBe(-32602)
  expect(JSON.stringify((await call('find_actions', { query: '匹配记忆' })).result)).toContain(
    'vell_list_memories',
  )
  store.editProject(p.id, (current) => {
    current.view = 'write'
    current.assistantMemories = [
      { id: 'a', updated: 1, text: '缩写手动' },
      { id: 'b', updated: 2, scope: 'pdf', recall: 'always', text: '仅用于阅读' },
      { id: 'c', updated: 3, scope: 'write', recall: 'relevant', text: '缩写写全称' },
      { id: 'd', updated: 4, recall: 'always', paused: true, text: '已经暂停' },
      { id: 'e', updated: 5, recall: 'always', text: '"'.repeat(8200) },
      { id: 'f', updated: 6, recall: 'relevant', text: '统计方法' },
    ]
  })
  const list = (await call('list_memories', { ...args, limit: 1 })).result.structuredContent
  expect(list).toMatchObject({
    total: 2,
    module: 'write',
    nextOffset: 1,
    items: [{ id: 'e', updated: 5, recall: 'always', paused: false, truncated: true }],
  })
  expect(JSON.stringify(list)).not.toMatch(/index|怎样写|已经暂停|仅用于阅读/)
  const second = (await call('list_memories', { ...args, offset: 1 })).result.structuredContent
  expect(second.items).toMatchObject([{ id: 'c', scope: 'write', recall: 'relevant' }])
  expect(
    (await call('get_record', { projectId: p.id, collection: 'memories', id: 'c' })).result.structuredContent,
  ).toMatchObject({ record: { text: '缩写写全称' } })
  for (const invalid of [{ projectId: hidden.id }, { forQuestion: '   ' }, { scope: 'pdf' }]) {
    const response = await call('list_memories', { ...args, ...invalid })
    expect(response.result?.isError || response.error).toBeTruthy()
  }
  close()
  expect((await call('list_memories', args)).result?.structuredContent).toBeUndefined()
})

test('MCP 使用查阅版本保护记忆，拒绝越权、过期写入和误新建，原样保存保持已有引用', async () => {
  const { vi } = await import('vitest')
  const { subscribe, snapshot } = await import('../actions/approval')
  const { store, p, hidden, call } = await fixture({ privateRecords: true, write: true })
  const projectId = p.id
  store.editProject(projectId, (current) => {
    current.assistantMemories = [{ id: 'existing', updated: 12, text: '原要求', recall: 'always' }]
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let confirm = true
  const requests: string[] = []
  const stop = subscribe(() => {
    const pending = snapshot()
    if (pending) {
      requests.push(pending.title)
      pending.respond(confirm)
    }
  })
  try {
    const target = { projectId, memoryId: 'existing', expectedUpdated: 12 }
    const same = await call('save_memory', { ...target, text: ' 原要求 ' })
    expect(same.result.structuredContent).toMatchObject({ updated: 12, unchanged: true })
    const changed = await call('save_memory', { ...target, text: '新要求' })
    const expectedUpdated = changed.result.structuredContent.updated
    expect(expectedUpdated).not.toEqual(12)
    for (const [name, args] of [
      ['save_memory', { ...target, text: '过期内容' }],
      ['delete_memory', target],
      ['set_memory_pause', { ...target, paused: true }],
      ['save_memory', { projectId, expectedUpdated, text: '误建' }],
      ['delete_memory', { ...target, expectedUpdated, projectId: hidden.id }],
    ] as const) {
      expect((await call(name, args)).result.isError).toBe(true)
    }
    expect(requests).toHaveLength(2)
    expect(currentProject(store.get().data!).assistantMemories).toMatchObject([
      { text: '新要求', updated: expectedUpdated },
    ])
    confirm = false
    const fresh = { ...target, expectedUpdated }
    expect((await call('delete_memory', fresh)).result.structuredContent.status).toBe('cancelled')
    confirm = true
    expect((await call('set_memory_pause', { ...fresh, paused: true })).result.structuredContent.paused).toBe(
      true,
    )
    expect((await call('delete_memory', fresh)).result.structuredContent.deleted).toBe(true)
    expect(currentProject(store.get().data!).assistantMemories).toEqual([])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})
