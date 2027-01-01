import { expect, test, vi } from 'vitest'
import { emptyWorkspace, currentProject, type Project } from '../../shared/model'
import { conversationPlan } from '../assistant/conversation'
import { historySources, staleReads, type HistoryGrant } from '../assistant/historySources'
import { permittedHistory, saveMemory } from '../assistant/memories'
import type { Args } from '../mcp/access'
import { createPaper } from '../workspace/shared'
import { WorkspaceStore } from '../workspace/store'
import { actions, listActions, parseAction } from './catalog'
import { actionSession, desktopRequest } from './execute'
import { desktopTools } from './desktop'
import type { Ask } from './approval'
import { safe } from './aliases'

async function fixture(ask: Ask = async () => true, save = true) {
  const w = emptyWorkspace()
  const p = currentProject(w)
  p.notes.push({ id: 'private-key-123', text: '原内容', modified: 1 })
  let data = JSON.stringify(w)
  const store = new WorkspaceStore({
    load: async () => ({ data, revision: 1 }),
    save: async (rev, value) => {
      if (!save) throw Error('workspace_conflict')
      data = value
      return rev + 1
    },
    readPdf: async () => new Uint8Array(),
    storePdf: async () => {},
  })
  await store.init()
  const live = () => currentProject(store.get().data!)
  const initial = live()
  const controller = new AbortController()
  const start = (snapshot = initial) => {
    store.editProject(initial.id, (x) =>
      x.messages.push({ id: 'task', sessionId: x.sessionId, question: '工作', answer: '', busy: true }),
    )
    const session = actionSession(store, snapshot, 'task', controller.signal, ask)
    const run = (name: string, args: Args = {}) => session.execute({ name: 'vell_' + name, args })
    return { run, session }
  }
  return { start, initial, store, controller, live }
}

// Replay the project-history grant for the tool response and a derived answer.
async function withHistory(seed: (p: Project) => void) {
  const { initial, store, live, controller } = await fixture()
  const edit = (change: (p: Project) => void) => store.editProject(initial.id, change)
  edit(seed)
  const snapshot = live()
  edit((p) => p.messages.push({ id: 'task', sessionId: p.sessionId, question: '核对', answer: '', busy: true }))
  const seen = historySources(live)
  const session = actionSession(store, snapshot, 'task', controller.signal, async () => true, seen.capture)
  const finish = (answer: string) => {
    edit((p) => {
      const task = p.messages[0]
      Object.assign(task, { answer, busy: false, excludeFromHistory: true })
      p.messages.push({ ...task, id: 'derived', question: '追问', answer: '据此整理' })
    })
    const records = seen.records()
    const granted = new Map<string, HistoryGrant>([
      ['task', { scope: 'project', records }],
      ['derived', { scope: 'project', records: [] }],
    ])
    const scopes = new Map([...granted].map(([id, grant]) => [id, grant.scope]))
    return () => {
      const p = live()
      const allowed = permittedHistory(p, scopes, staleReads(p, granted)).history
      return conversationPlan(p, {}, allowed).request.history
    }
  }
  return { session, edit, finish, live }
}

test.each(['list', 'record'])('证据关系 %s 只跟踪返回页的原始笔记，改写或删除后撤销后续历史', async (mode) => {
  const { session, edit, finish } = await withHistory((p) => {
    p.papers.push(createPaper('paper-private', '原文.pdf', 10))
    const source = { paperId: 'paper-private', page: 2, quote: '摘录' }
    const text = 'MRR=0.347 ' + '记录'.repeat(3600) + ' MRR=0.347'
    p.notes = ['first', 'second'].map((key) => ({ id: key + '-private', text, modified: 1, source }))
  })
  const { result } = await session.execute(
    mode === 'list'
      ? { name: 'vell_list_evidence', args: { offset: 1, limit: 1 } }
      : { name: 'vell_get_record', args: { collection: 'evidence', index: 1, offset: 7000 } },
  )
  expect(JSON.stringify(result)).toContain('MRR=0.347')
  expect(JSON.stringify(result)).not.toMatch(/-private|note:|noteId/)
  const history = finish('MRR=0.347')
  edit((p) => p.notes.shift())
  expect(JSON.stringify(history())).toContain('MRR=0.347')
  edit((p) => {
    if (mode === 'list') p.notes[0].text = 'MRR=0.928'
    else p.notes.pop()
  })
  expect(history()).toEqual([])
})

test('证据关系回传的实验原文随对应实验撤销', async () => {
  const { session, edit, finish } = await withHistory((p) => {
    p.papers.push(createPaper('paper-private', '原文.pdf', 10))
    p.runs.push({
      id: 'run-private',
      name: '复现实验',
      config: '',
      log: '',
      created: 1,
      result: 'MRR=0.347',
      source: { paperId: 'paper-private', page: 1, quote: '基准数据' },
    })
  })
  const { result } = await session.execute({ name: 'vell_list_evidence', args: {} })
  expect(result.items).toMatchObject([{ text: '复现实验', source: { quote: '基准数据' } }])
  expect(JSON.stringify(result)).not.toMatch(/-private|run:|runId|0\.347/)
  const history = finish('基准数据')
  expect(JSON.stringify(history())).toContain('基准数据')
  edit((p) => {
    p.runs[0].source = undefined
  })
  expect(history()).toEqual([])
})

test.each([
  ['修改', 0.875],
  ['新增', 0.375],
  ['删除', 0.25],
] as const)('实验汇总后%s运行记录，历史和下次汇总不再沿用旧值', async (operation, expected) => {
  const { session, edit, finish, live } = await withHistory((p) => {
    p.runs = ['0.25', '0.75'].map((value, i) => ({
      id: 'run-private-' + i,
      name: 'R' + i,
      result: 'MRR: ' + value,
      config: '',
      log: '',
      created: i,
    }))
  })
  const query = { name: 'vell_summarize_metrics', args: { metric: 'MRR' } }
  const { result } = await session.execute(query)
  expect(result.groups).toMatchObject([{ value: 0.5, included: 2 }])
  expect(JSON.stringify(result)).not.toContain('run-private')
  const history = finish('均值为 0.5')
  edit((p) => {
    p.notes[0].text = '无关修改'
    p.runs[0].log = '统计中不使用的日志'
    p.runs.reverse()
  })
  expect(JSON.stringify(history())).toContain('均值为 0.5')
  edit((p) => {
    p.runs.reverse()
    if (operation === '修改') p.runs[0].result = 'MRR: 1'
    else if (operation === '新增') p.runs.push({ ...p.runs[0], id: 'extra', result: 'MRR: 0.125' })
    else p.runs.pop()
  })
  expect(history()).toEqual([])
  const latest = await withHistory((p) => {
    p.runs = structuredClone(live().runs)
  })
  const fresh = await latest.session.execute(query)
  expect(fresh.result.groups).toMatchObject([{ value: expected }])
})

test('实验指标目录为空时也保留检查依据，新增第一条实测结果后不再复述无数据', async () => {
  const { session, edit, finish } = await withHistory((p) => {
    p.runs = []
  })
  const response = await session.execute({ name: 'vell_summarize_metrics', args: {} })
  expect(response.result).toEqual({ metrics: [] })
  const history = finish('还没有实际测量的指标')
  expect(JSON.stringify(history())).toContain('还没有实际测量的指标')
  edit((p) => {
    p.runs.push({ id: 'fresh', name: 'R28', result: 'MRR: 0.347', created: 1, config: '', log: '' })
  })
  expect(history()).toEqual([])
})

test.each(['read_project', 'vell_list_drafts', 'vell_get_record'])('%s 文稿随段落修改撤销，跳转位置不影响历史', async (name) => {
  const { session, edit, finish } = await withHistory((p) => {
    p.drafts[0].blocks[0].text = 'MRR=0.347'
  })
  const { result } = name === 'read_project'
    ? await session.read(name, { id: 'draft:1' })
    : await session.execute({ name, args: name === 'vell_get_record' ? { collection: 'paragraphs', index: 0 } : {} })
  expect(JSON.stringify(result)).toContain('MRR=0.347')
  const history = finish('MRR=0.347')
  edit((p) => { p.drafts[0].modified = Date.now() })
  expect(JSON.stringify(history())).toContain('MRR=0.347')
  edit((p) => { p.drafts[0].blocks[0].text = 'MRR=0.811' })
  expect(history()).toEqual([])
})

test.each([true, false])('演示提纲跟踪实际引用的实验名称，冻结版本 %s', async (frozen) => {
  const { session, edit, finish } = await withHistory((p) => {
    const run = { id: 'private-run', name: '原实验', config: '', log: '', created: 1, result: 'MRR=0.347' }
    p.runs.push(run)
    p.drafts[0].blocks = [{ id: 'a', text: '复现结果', runId: run.id }]
    if (frozen) p.drafts[0].frozenRuns = [{ ...run }]
  })
  const { result } = await session.execute({ name: 'vell_export_draft', args: { format: 'slides' } })
  expect(JSON.stringify(result)).toContain('原实验')
  const history = finish('原实验')
  edit((p) => { p.runs[0].name = '新实验' })
  if (frozen) expect(JSON.stringify(history())).toContain('原实验')
  else expect(history()).toEqual([])
})

test.each(['citation_uses', 'bibliography'])('LaTeX %s 在新增引用或匹配歧义后不再沿用旧结果', async (format) => {
  const { session, edit, finish } = await withHistory((p) => {
    p.papers.push({ ...createPaper('private-paper', '原文.pdf', 12), doi: '10.1234/x' })
    p.drafts[0].texProject = { main: 'main.tex', files: [
      { name: 'refs.bib', text: '@article{refA,title={Experiment},author={Tester},year={2026},doi={10.1234/x}}' },
      { name: 'body.tex', text: 'Introduction' },
    ] }
  })
  const uses = format === 'citation_uses'
  const { result } = await session.execute({
    name: 'vell_export_draft', args: { format, ...(uses && { paperId: 'paper:1' }) },
  })
  if (uses) expect(result).toEqual({ uses: [] })
  else expect(result).toMatchObject({ entries: [{ paperId: 'paper:1' }] })
  const history = finish('查阅结果')
  edit((p) => { p.papers[0].page = 3 })
  expect(JSON.stringify(history())).toContain('查阅结果')
  edit((p) => {
    if (uses) p.drafts[0].texProject!.files[1].text += ' \\cite{refA}'
    else p.papers.push({ ...p.papers[0], id: 'duplicate' })
  })
  expect(history()).toEqual([])
})

test.each(['mindmap', 'plot'])('只跟踪可视化列表返回的 %s，忽略折叠和媒体', async (kind) => {
  const { session, edit, finish } = await withHistory((p) => {
    p.mindMaps = [{ id: 'm', updated: 1, nodes: [{ id: 'n', topic: '原主题' }] }]
    p.plots = [{ id: 'd', kind: 'diagram', name: '原绘图', updated: 1, width: 85, height: 700, font: 'sans', nodes: [], edges: [] }]
  })
  const { result } = await session.execute({ name: 'vell_list_visuals', args: { kind } })
  const answer = kind === 'plot' ? '原绘图' : '原主题'
  expect(JSON.stringify(result)).toContain(answer)
  const history = finish(answer)
  edit((p) => {
    const map = p.mindMaps![0]
    map.nodes[0].expanded = false
    map.nodes[0].content = { audio: 'AAAA' }
    map.updated++
    if (kind === 'plot') map.nodes[0].topic = '修改无关主题'
    else p.plots![0].name = '修改无关绘图'
  })
  expect(JSON.stringify(history())).toContain(answer)
  edit((p) => {
    if (kind === 'plot') p.plots![0].name = '新绘图'
    else p.mindMaps![0].nodes[0].topic = '新主题'
  })
  expect(history()).toEqual([])
})

test.each(['annotations', 'studies', 'matrix'])('文献 %s 在翻页和调序后继续核对相同记录', async (kind) => {
  const { session, edit, finish } = await withHistory((p) => {
    const paper = createPaper('paper-a', '论文.pdf', 12)
    const source = { paperId: paper.id, page: 2, quote: '实验结果' }
    paper.annotations = [{ id: 'a', source, note: '原始实验' }]
    paper.studies = [{ id: 's', paperId: paper.id, created: 1, task: '精读', start: 1, count: 1, text: '原始实验' }]
    paper.result = '原始实验'
    p.papers = [paper, createPaper('paper-b', '另一篇.pdf', 12)]
  })
  const { result } = await session.execute({ name: 'vell_list_' + kind, args: { limit: 1 } })
  expect(JSON.stringify(result)).toContain('原始实验')
  const history = finish('原始实验')
  edit((p) => {
    p.papers[0].page = 2
    p.papers[0].zoom = 1.5
    p.papers.reverse()
  })
  expect(JSON.stringify(history())).toContain('原始实验')
  edit((p) => {
    const paper = p.papers[1]
    if (kind === 'annotations') paper.annotations![0].note = '已更正'
    else if (kind === 'studies') paper.studies = []
    else paper.result = '已更正'
  })
  expect(history()).toEqual([])
})

test.each(['vell_get_project', 'vell_list_code', 'vell_list_reviews', 'vell_list_plans'])(
  '%s 核对来源，保留原回答但撤销后续引用',
  async (name) => {
    const { session, live, edit, finish } = await withHistory((p) => {
      p.question = '原研究问题'
      p.codeSnapshots = [{
        id: 'private-snapshot', name: '程序', created: 1,
        files: [{ path: 'run.py', text: 'mrr = 0.347', sha256: 'a'.repeat(64) }],
      }]
      p.submissions = [{
        id: 'private-submission', venue: '投稿', draftId: p.draftId, status: '返修', deadline: '',
        comments: [{ id: 'private-comment', text: '原意见', reply: '原答复', resolved: false }],
      }]
      p.plans = [{
        id: 'private-plan', kind: '假设', done: false, date: '',
        versions: [{ text: '原假设', sources: [], created: 1 }],
      }]
    })
    const { result } = await session.execute({ name, args: {} })
    expect(JSON.stringify(result)).toMatch(/原研究问题|0\.347|原答复|原假设/)
    expect(JSON.stringify(result)).not.toContain('private-')
    const history = finish('原回答')
    edit((p) => { p.notes[0].text = '另一条记录' })
    expect(JSON.stringify(history())).toContain('原回答')
    edit((p) => {
      if (name === 'vell_get_project') p.question = '新研究问题'
      if (name === 'vell_list_code') p.codeSnapshots = []
      if (name === 'vell_list_reviews') p.submissions[0].comments[0].reply = '新答复'
      if (name === 'vell_list_plans') p.plans![0].versions[0].text = '修订假设'
    })
    expect(history()).toEqual([])
    expect(live().messages[0].answer).toBe('原回答')
  },
)

test('读取快照到交付之间变化的记录拒绝回传，不影响后续无关回答', async () => {
  const { session, edit, finish } = await withHistory((p) => { p.notes[0].text = '旧结论' })
  edit((p) => { p.notes[0].text = '新结论' })
  await expect(session.read('read_project', { id: 'note:1' })).rejects.toThrow('资料已变化')
  const history = finish('无关回答')
  expect(JSON.stringify(history())).toContain('无关回答')
})

test('助手能发现关键词检索，按返回的本轮编号核对原文，越权和取消不交付结果', async () => {
  const { start, controller } = await fixture()
  const { session, run } = start()
  expect(listActions({ query: 'BM25' })).toMatchObject({
    actions: [['vell_search', expect.any(String), expect.stringContaining('mode')]],
  })
  expect(listActions({ name: 'vell_search' })).toMatchObject({
    inputSchema: { properties: { mode: { enum: ['exact', 'keywords', 'hybrid', 'auto'] } } },
  })
  const args = { mode: 'keywords', query: '原内容是什么？', limit: 1 }
  await expect(run('search', { ...args, projectId: 'other' })).rejects.toThrow()
  const result = (await run('search', args)).result
  expect(result).toMatchObject({ items: [{ id: 'note:1', offset: 0, snippet: '原内容' }], mode: 'keywords' })
  expect(JSON.stringify(result)).not.toContain('private-key')
  const { id, offset } = result.items[0]
  expect((await session.read('read_project', { id, offset })).result).toMatchObject({ text: '原内容' })
  const pending = run('search', args)
  controller.abort()
  await expect(pending).rejects.toThrow()
})

test('智能检索分流，默认为问句确认混合检索，取消不退回其他结果', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, initial, live } = await fixture(ask)
  store.editProject(initial.id, (p) => {
    p.notes[0].text = 'R28 实测 MRR 为 0.34。'
    p.notes.push({ id: 'another', text: 'R280 实测 MRR 为 0.347。', modified: 1 })
    p.assistantMemories = [{ id: 'private', text: 'R28 私有记忆', updated: 1 }]
  })
  const invoke = vi.fn(async (_cmd, { input }: { input: string[] }) => input.map(() => [1, 0]))
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ port: '11434', model: 'local-only' }) })
  try {
    const { run, session } = start(live())
    expect(JSON.stringify(listActions({ query: '智能检索' }))).toContain('vell_search')
    const find = (query: string) => run('search', { kind: 'note', mode: 'auto', query })
    for (const query of ['R28 MRR', '0.34', '「R28 实测」']) {
      const { result } = await find(query)
      expect(result).toMatchObject({
        mode: query.startsWith('「') ? 'exact' : 'keywords', items: [{ id: 'note:1' }],
      })
    }
    expect(ask).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
    const query = '本次实验的主要评价指标是什么？'
    const { result } = await session.read('search_project', { kind: 'note', query })
    expect(result).toMatchObject({ mode: 'hybrid', status: 'completed', candidateOnly: true })
    expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/私有记忆|private-key/)
    expect(ask).toHaveBeenCalledTimes(1)
    invoke.mockClear()
    ask.mockResolvedValueOnce(false)
    expect((await find(query)).result).toEqual({ status: 'cancelled' })
    await expect(find(query)).rejects.toThrow(/取消/)
    await expect(run('search', { mode: 'hybrid', query })).rejects.toThrow(/取消/)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(invoke).not.toHaveBeenCalled()
    expect((await find('0.34')).result).toMatchObject({ items: [{ id: 'note:1' }] })
  } finally {
    vi.unstubAllGlobals()
  }
})

test('混合检索确认后只把选定科研字段交给本机模型，候选能读回，拒绝后本轮不重复询问', async () => {
  const ask = vi.fn(async () => true)
  const { start, store, initial } = await fixture(ask)
  const invoke = vi.fn(async (cmd: string, { input }: { input: string[] }) => {
    expect(cmd).toBe('local_embeddings')
    return input.map(() => [1, 0])
  })
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ port: '11434', model: 'local-only' }) })
  try {
    const { run, session } = start()
    const args = { query: 'example', kind: 'note', mode: 'hybrid' }
    expect(listActions({ query: '编号匹配' })).toMatchObject({
      actions: [['vell_search', expect.any(String), expect.stringContaining('mode')]],
    })
    expect(listActions({ name: 'vell_search' })).toMatchObject({
      description: expect.stringContaining('unmatchedIdentifiers'),
    })
    expect(listActions({ query: '混合检索' })).toMatchObject({
      actions: [['vell_search', expect.any(String), expect.stringContaining('mode')]],
    })
    for (const extra of [{ port: 1234 }, { model: 'other' }, { projectId: 'other' }, { input: ['x'] }])
      await expect(run('search', { ...args, ...extra })).rejects.toThrow()
    await expect(session.read('search_project', { ...args, kind: 'code' })).rejects.toThrow()
    expect(ask).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
    const found = await run('search', args)
    expect(found.sources).toBeUndefined()
    expect(found.result).toMatchObject({
      status: 'completed',
      mode: 'hybrid',
      candidateOnly: true,
      items: [{ id: 'note:1', match: '语义', similarity: 1, snippet: '原内容', offset: 0 }],
    })
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ title: '本机混合检索', origin: 'Vell 助手' }),
      expect.any(AbortSignal),
    )
    expect(invoke.mock.calls.map(([, a]) => a.input)).toEqual([['example'], ['原内容']])
    expect(JSON.stringify(found)).not.toMatch(/private-key|local-only|11434/)
    const [hit] = found.result.items
    expect((await session.read('read_project', { id: hit.id, offset: hit.offset })).result).toMatchObject({
      text: '原内容',
    })
    ask.mockResolvedValueOnce(false)
    expect((await session.read('search_project', args)).result).toEqual({ status: 'cancelled' })
    await expect(run('search', args)).rejects.toThrow('取消')
    expect(ask).toHaveBeenCalledTimes(2)
    expect(invoke).toHaveBeenCalledTimes(2)
    expect((await run('search', { query: '原内容' })).result.items).toHaveLength(1)
    expect(store.get().data!.active).toBe(initial.id)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('混合检索在批准前后均检查项目内容，已修改的旧快照不能交给模型', async () => {
  const ask = vi.fn(async () => true)
  const { start, initial, store } = await fixture(ask)
  const invoke = vi.fn()
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ port: '11434', model: 'local-only' }) })
  try {
    const { run } = start()
    const args = { query: 'test', mode: 'hybrid' }
    ask.mockImplementationOnce(async () => {
      store.editProject(initial.id, (p) => {
        p.notes[0].text = '已变更'
      })
      return true
    })
    await expect(run('search', args)).rejects.toThrow('变化')
    await expect(run('search', args)).rejects.toThrow('更改')
    expect(ask).toHaveBeenCalledTimes(1)
    expect(invoke).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('按需发现操作，约束内部项目范围，拒绝额外参数、本机 ID 和错误类型', async () => {
  const list = listActions({})
  expect(new TextEncoder().encode(JSON.stringify(list)).length).toBeLessThan(48000)
  expect(list).toMatchObject({
    skills: expect.arrayContaining([
      ['plots', '绘图'],
      ['temporary', '临时阅读'],
    ]),
  })
  expect(new Set(actions.map((t) => t.name)).size).toBe(actions.length)
  for (const spec of actions) {
    expect(spec.inputSchema.properties).not.toHaveProperty('projectId')
    expect(listActions({ name: spec.name })).not.toHaveProperty('apply')
  }
  expect(() => parseAction({ name: 'vell_save_note', args: { projectId: 'other', text: 'x' } })).toThrow()
  const ask = vi.fn(async () => true)
  const { start } = await fixture(ask)
  const { run } = start()
  for (const noteId of ['private-key-123', 'draft:1', 'note:5'])
    await expect(run('save_note', { noteId, text: 'x' })).rejects.toThrow()
  await expect(run('import_pdf', { path: '/tmp/other.pdf' })).rejects.toThrow()
  await expect(run('read_temporary', { path: '/tmp/other.txt' })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  expect(safe('https://github.com/example/example')).toBe('https://github.com/example/example')
  expect(safe('/Users/me/private.txt')).not.toContain('private')
})

test('当前轮写入后可继续读取、引用和编辑，插到列表前面的笔记不占用原编号', async () => {
  const { start, live } = await fixture()
  const { run, session } = start()
  const created = await run('save_note', { text: 'xERTE 读书笔记' })
  expect(created.result).toMatchObject({ status: 'saved', noteId: 'note:2' })
  expect((await session.read('read_project', { id: 'note:2' })).result).toMatchObject({
    text: 'xERTE 读书笔记',
  })
  await run('save_note', { noteId: 'note:1', text: '改旧笔记' })
  expect(live().notes.map((n) => n.text)).toEqual(['xERTE 读书笔记', '改旧笔记'])
  const list = await run('list_notes')
  expect(JSON.stringify(list)).not.toContain('private-key')
  expect(list.result).toMatchObject({ items: [{ id: 'note:2' }, { id: 'note:1' }] })
  const d = await run('save_draft', { title: '方法' })
  expect(d.result).toMatchObject({ draftId: 'draft:2' })
  const paragraph = await run('save_paragraph', { draftId: 'draft:2', noteId: 'note:2', text: '时序推理' })
  expect(paragraph.result.blockId).toMatch(/^block:/)
  expect(JSON.stringify((await run('list_paragraphs')).result)).toContain('时序推理')
  const plan = await run('save_plan', { text: '复核论文' })
  expect((await run('save_plan', { planId: plan.result.planId, done: true })).result).toMatchObject({
    done: true,
  })
  const excerpt = await run('capture_web', {
    title: '网页',
    url: 'https://example.org/full?token=123',
    quote: '网页摘录',
  })
  expect(excerpt.result.noteId).toBe('note:3')
  expect(live().notes[0].web?.url).toBe('https://example.org/full')
})

test('用同一编号创建、修改、打开图形，拒绝循环父子关系和无效连线', async () => {
  const { start, live } = await fixture()
  const { run } = start()
  const diagram = await run('create_diagram', {
    title: '推理',
    nodes: ['输入', '输出'],
    edges: [{ from: 1, to: 2 }],
  })
  expect(diagram.result.plotId).toBe('plot:1')
  await run('edit_diagram', {
    plotId: 'plot:1',
    changes: [
      { node: 2, label: '预测' },
      { from: 1, to: 2, dashed: true, route: 'curve' },
      { shape: 'stack', label: '特征', x: 120, y: 130, bold: true },
      { from: 3, to: 2, arrow: 'both' },
    ],
  })
  await expect(run('edit_diagram', { plotId: 'plot:1', changes: [{ from: 2, to: 2 }] })).rejects.toThrow()
  expect(live().plots?.[0]).toMatchObject({
    nodes: [{}, {}, { shape: 'stack' }],
    edges: [{ route: 'curve' }, { arrow: 'both' }],
  })
  await run('edit_diagram', { plotId: 'plot:1', changes: [{ node: 3, remove: true }], sketch: true })
  expect(live().plots?.[0]).toMatchObject({ nodes: [{}, {}], edges: [{ route: 'curve' }], sketch: true })
  const mind = await run('create_mindmap', { title: '方法', nodes: [{ parent: 0, topic: '模型' }] })
  expect(mind.result.mindMapId).toBe('mindmap:1')
  await run('edit_mindmap', { mindMapId: 'mindmap:1', changes: [{ parent: 2, topic: 'TRGA' }] })
  await expect(
    run('edit_mindmap', { mindMapId: 'mindmap:1', changes: [{ node: 2, parent: 3 }] }),
  ).rejects.toThrow()
  const plot = await run('save_plot', { name: '表格', table: 'date,score\n1,3\n2,5' })
  expect(plot.result.plotId).toBe('plot:2')
  await run('save_plot', { plotId: 'plot:2', title: '实验比较' })
  expect(JSON.stringify((await run('list_visuals')).result)).toContain('预测')
  expect(JSON.stringify((await run('list_visuals')).result)).toContain('TRGA')
  await run('open', { view: 'plots', id: 'plot:1' })
  expect(live().plots?.find((d) => d.id === live().plotId)?.name).toBe('推理')
  await run('open', { view: 'mindmap', id: 'mindmap:1' })
  expect(live().mindMaps?.[0].nodes).toHaveLength(3)
  expect(live().view).toBe('mindmap')
})

test('助手能组合、复制和改接图形，拒绝越界坐标、越权和被取消的编辑', async () => {
  let allow = true
  const { start, live } = await fixture(async () => allow)
  const { run } = start()
  const { result } = await run('create_diagram', {
    title: '实验',
    nodes: ['输入', '输出'],
    edges: [{ from: 1, to: 2 }],
  })
  const plotId = result.plotId
  const group = { action: 'group', nodes: [1, 2] }
  await run('edit_diagram', { plotId, transform: group })
  await run('edit_diagram', { plotId, transform: { ...group, action: 'duplicate', dx: 0, dy: 50 } })
  await run('edit_diagram', {
    plotId,
    changes: [
      { edge: 2, to: 1, label: '回传' },
      { startPoint: [10, 10], endPoint: [90, 10], arrow: 'none', label: '标尺' },
    ],
  })
  expect((await run('list_visuals', { kind: 'plot' })).result).toMatchObject({
    items: [
      {
        plotId,
        nodes: [{ group: 1 }, { group: 1 }, { group: 2 }, { group: 2 }],
        edges: [
          { from: 1, to: 2 },
          { from: 3, to: 1, label: '回传' },
          { startPoint: [10, 10], label: '标尺' },
        ],
      },
    ],
  })
  const lower = { action: 'backward', nodes: [2] }
  expect((await run('edit_diagram', { plotId, transform: lower })).result.status).toBe('saved')
  expect((await run('list_visuals', { plotId })).result).toMatchObject({
    items: [
      {
        nodes: [{ label: '输出' }, { label: '输入' }, {}, {}],
        edges: [{ from: 2, to: 1 }, { from: 3, to: 2 }, {}],
      },
    ],
  })
  const before = JSON.stringify(live().plots)
  await expect(run('edit_diagram', { plotId, changes: [{ edge: 3, endPoint: [2000, 0] }] })).rejects.toThrow()
  await expect(run('edit_diagram', { plotId: 'plot:8', transform: group })).rejects.toThrow()
  allow = false
  const cancelled = await run('edit_diagram', { plotId, transform: { ...group, action: 'remove' } })
  expect(cancelled.result.status).toBe('cancelled')
  expect(JSON.stringify(live().plots)).toBe(before)
})

test('取消后不重复追问，不允许停止任务后提交或替换用户在确认期间修改的目标', async () => {
  const ask = vi.fn(async () => false)
  const cancelled = await fixture(ask)
  const { run } = cancelled.start()
  expect((await run('save_note', { text: '取消' })).result.status).toBe('cancelled')
  await expect(run('save_note', { text: '再试' })).rejects.toThrow(/取消/)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(cancelled.live().notes).toHaveLength(1)
  const stale = await fixture(async () => {
    stale.store.editProject(stale.initial.id, (p) => {
      p.notes[0].text = '用户输入'
    })
    return true
  })
  await expect(stale.start().run('save_note', { noteId: 'note:1', text: '模型覆盖' })).rejects.toThrow(/变化/)
  expect(stale.live().notes[0].text).toBe('用户输入')
  const stopped = await fixture(async () => {
    stopped.controller.abort()
    return true
  })
  await expect(stopped.start().run('save_note', { text: '已停止' })).rejects.toThrow()
  expect(stopped.live().notes).toHaveLength(1)
  const failed = await fixture(undefined, false)
  await expect(failed.start().run('save_note', { text: '冲突' })).rejects.toThrow(/尚未保存/)
})

test('敏感资料仅本轮使用，外部桌面工具遇到取消和共享失效必须中止', async () => {
  const { store, initial, start } = await fixture()
  const spec = desktopTools.find((t) => t.name === 'vell_list_visuals')!
  let active = true
  const external = (ask: Ask) =>
    desktopRequest(store, initial, spec, { projectId: initial.id }, () => active, ask)
  expect(await external(async () => false)).toEqual({ status: 'cancelled' })
  expect(await external(async () => true)).toMatchObject({ items: [], total: 0 })
  await expect(
    external(async () => {
      active = false
      return true
    }),
  ).rejects.toThrow()
  const { run } = start()
  expect((await run('list_messages')).privateRead).toBe(true)
  store.edit((w) => {
    w.settings.tools = false
  })
  await expect(run('save_plan', { text: '越权' })).rejects.toThrow()
})

test('切换模型必须由本机选择，确认期间撤销共享或停止任务都不再切换', async () => {
  const switchModel = vi.fn(() => ({ status: 'switched', message: '已切换' }))
  const { store, initial, start } = await fixture()
  const spec = desktopTools.find((t) => t.name === 'vell_switch_model')!
  let active = true
  await expect(
    desktopRequest(
      store,
      initial,
      spec,
      { projectId: initial.id },
      () => active,
      async () => {
        active = false
        return { switchModel }
      },
    ),
  ).rejects.toThrow()
  await expect(start().run('switch_model')).rejects.toThrow(/选择目标模型/)
  const stopped = await fixture(async () => {
    stopped.controller.abort()
    return { switchModel }
  })
  await expect(stopped.start().run('switch_model')).rejects.toThrow()
  expect(switchModel).not.toHaveBeenCalled()
})

test('助手能逐一执行已公开的集合查询，编号可用于继续操作、恢复和汇总', async () => {
  const { start } = await fixture()
  const { run } = start()
  for (const action of actions.filter((item) => item.name.startsWith('vell_list_'))) {
    const result = await run(action.name.slice(5))
    expect(Array.isArray(result.result.items), action.name).toBe(true)
  }
  const noteId = 'note:1'
  await run('trash_note', { noteId })
  expect((await run('list_deleted_notes')).result.items).toMatchObject([{ id: noteId }])
  await run('restore_note', { noteId })
  expect((await run('get_record', { id: noteId, collection: 'notes' })).result).toMatchObject({
    id: noteId,
    text: '原内容',
  })
  const ref = await run('save_reference', { title: 'xERTE' })
  expect(ref.result.paperId).toBe('candidate:1')
  expect(
    (await run('screen_paper', { paperId: ref.result.paperId, status: 'included' })).result,
  ).toMatchObject({ status: 'saved', recordStatus: 'included' })
  const experiment = await run('save_run', { name: '实验', status: '已记录', result: 'MRR: 40.79' })
  expect(experiment.result).toMatchObject({ status: 'saved', runId: 'run:1' })
  expect((await run('summarize_metrics', { metric: 'MRR' })).result.groups).toMatchObject([{ value: 40.79 }])
})

test('按模块发现工具，历史搜索逐次确认并排除隔离内容，撤销时不返回记录', async () => {
  const ask = vi.fn(async () => true)
  const { start, initial, store } = await fixture(ask)
  store.editProject(initial.id, (p) => {
    p.messages.push(
      { sessionId: p.sessionId, id: 'old', question: 'xERTE', answer: '子图' },
      { sessionId: p.sessionId, id: 'secret', question: 'xERTE', answer: '不公开', excludeFromHistory: true },
      {
        sessionId: p.sessionId,
        id: 'mixed',
        question: '仅本轮',
        answer: '本地原文',
        materialLabels: ['私有.tex', '出处.bib', '方法.pdf'],
        coverage: { total: 3, pages: [1], partial: [0], order: [2, 0, 1] },
        excludeFromHistory: true,
      },
    )
  })
  const session = actionSession(
    store,
    currentProject(store.get().data!),
    'task',
    new AbortController().signal,
    ask,
  )
  start()
  expect(JSON.stringify(listActions({ module: '导图' }))).toContain('vell_create_mindmap')
  expect(
    JSON.stringify((await session.execute({ name: 'vell_find_actions', args: { query: '笔记' } })).result),
  ).toContain('vell_save_note')
  const match = await session.execute({ name: 'vell_search_history', args: { query: 'xERTE' } })
  expect(match.privateRead).toBe(true)
  expect(JSON.stringify(match.result)).toContain('子图')
  expect(JSON.stringify(match.result)).not.toContain('不公开')
  const progress = await session.execute({ name: 'vell_task_progress', args: {} })
  expect(progress.privateRead).toBe(true)
  expect(JSON.stringify(listActions({ query: '阅读进度' }))).toContain('vell_task_progress')
  expect(progress.result).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({ reading: { total: 3, complete: 1, partial: 1, unread: 1 } }),
    ]),
  })
  expect(JSON.stringify(progress.result)).not.toMatch(/仅本轮|私有|本地原文|\.bib|\.pdf/)
  await expect(
    session.execute({ name: 'vell_task_progress', args: { projectId: 'elsewhere' } }),
  ).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(2)
  const cancelled = await fixture(async () => false)
  const denied = cancelled.start()
  expect((await denied.run('task_progress')).result).toMatchObject({ status: 'cancelled' })
  expect((await denied.run('search_history', { query: 'xERTE' })).result).toMatchObject({
    status: 'cancelled',
  })
})

test('助手经确认只追溯已完成轮次的记忆编号，查正文需另行确认，取消后不重复询问', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, initial, store, live } = await fixture(ask)
  store.editProject(initial.id, (p) => {
    p.assistantMemories = [
      { id: 'raw-manual', text: '私有设置', updated: 3 },
      { id: 'raw-auto', text: '私有偏好', updated: 2, recall: 'always' },
      { id: 'raw-edited', text: '私有新版', updated: 4 },
    ]
    const row = { sessionId: p.sessionId, question: '私有问题', answer: '私有回答', excludeFromHistory: true }
    p.messages.push(
      { ...row, id: 'raw-old', sessionId: 'old' },
      { ...row, id: 'raw-draft', unsent: true },
      {
        ...row,
        id: 'raw-first',
        memoryRefs: [
          { id: 'raw-auto', updated: 2 },
          { id: 'raw-edited', updated: 3 },
        ],
      },
      {
        ...row,
        id: 'raw-second',
        materialLabels: ['私有记忆', '私有文献'],
        coverage: { total: 2, order: [1, 0], pages: [1], partial: [0] },
        materialMemoryRefs: [{ index: 0, id: 'raw-manual', updated: 3 }],
      },
      { ...row, id: 'raw-error', error: '私有错误' },
    )
  })
  const { run } = start(live())
  expect(JSON.stringify(listActions({ query: '记忆' }))).toContain('vell_turn_memories')
  expect(listActions({ name: 'vell_turn_memories' })).toMatchObject({
    inputSchema: { properties: { turn: { type: 'integer' } } },
  })
  await expect(run('turn_memories', { projectId: initial.id })).rejects.toThrow()
  await expect(run('turn_memories', { turn: 0 })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const latest = await run('turn_memories')
  expect(latest.privateRead).toBe(true)
  expect(latest.result).toEqual({
    turn: 2, total: 1, nextOffset: null,
    items: [{ kind: 'manual', status: 'current', memoryId: 'memory:1' }],
  })
  expect(ask).toHaveBeenCalledTimes(1)
  const first = (await run('turn_memories', { turn: 1, limit: 1 })).result
  expect(first).toEqual({
    turn: 1, total: 2, nextOffset: 1,
    items: [{ kind: 'automatic', status: 'current', memoryId: 'memory:2' }],
  })
  const next = (await run('turn_memories', { turn: 1, offset: first.nextOffset })).result
  expect(next).toEqual({
    turn: 1, total: 2, nextOffset: null,
    items: [{ kind: 'automatic', status: 'changed' }],
  })
  expect(ask).toHaveBeenCalledTimes(3)
  const id = latest.result.items[0].memoryId
  const detail = await run('get_record', { collection: 'memories', id })
  expect(detail.result).toMatchObject({ id, text: '私有设置' })
  expect(ask).toHaveBeenCalledTimes(4)
  expect(JSON.stringify((await run('task_progress')).result)).not.toMatch(/raw-|私有|memory:|memoryId|manual/)
  for (const turn of [3, 4]) await expect(run('turn_memories', { turn })).rejects.toThrow()
  ask.mockResolvedValueOnce(false)
  const cancelled = await run('turn_memories', { turn: 2 })
  expect(cancelled.result).toMatchObject({ status: 'cancelled' })
  expect(JSON.stringify(cancelled.result)).not.toMatch(/raw-|私有|memory:|items/)
  await expect(run('turn_memories')).rejects.toThrow()
})

test.each(['轮次', '记忆', '资料标签', '会话', '任务'])('助手确认期间%s改变时不交付记忆编号', async (change) => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, initial, store, live, controller } = await fixture(ask)
  store.editProject(initial.id, (p) => {
    const ref = { id: 'memory-key', updated: 1 }
    p.assistantMemories = [{ ...ref, text: '私有正文' }]
    p.messages.push({
      id: 'previous',
      sessionId: p.sessionId,
      question: '问',
      answer: '答',
      excludeFromHistory: true,
      materialLabels: ['项目记忆 · 1'],
      coverage: { total: 1, pages: [0], order: [0] },
      materialMemoryRefs: [{ ...ref, index: 0 }],
    })
  })
  const { run } = start(live())
  ask.mockImplementationOnce(async () => {
    if (change === '任务') controller.abort()
    else
      store.editProject(initial.id, (p) => {
        if (change === '轮次') p.messages[0].id = 'replacement'
        if (change === '资料标签') delete p.messages[0].materialLabels
        if (change === '会话') p.sessionId = 'new'
        if (change === '记忆') p.assistantMemories![0].updated++
      })
    return true
  })
  await expect(run('turn_memories', { turn: 1 })).rejects.toThrow()
  expect(ask).toHaveBeenCalledOnce()
})

test('同任务和中断续做使用本地回执，不重复保存或重放未核实的操作', async () => {
  const ask = vi.fn(async () => true)
  const { store, start, initial, live } = await fixture(ask)
  const { run } = start()
  const args = { text: '研究结论' }
  await run('save_note', args)
  expect((await run('save_note', args)).result).toMatchObject({ status: 'already_saved', noteId: 'note:2' })
  expect(live().notes).toHaveLength(2)
  const receipt = live().messages[0].receipts![0]
  expect(receipt.status).toBe('saved')
  expect(JSON.stringify(receipt)).not.toContain(args.text)
  store.editProject(initial.id, (p) => {
    p.messages[0].busy = false
    p.messages[0].error = '停止'
    p.messages.push({ ...p.messages[0], id: 'resume', busy: true, error: undefined })
  })
  const session = actionSession(store, live(), 'resume', new AbortController().signal, ask)
  const repeat = () => session.execute({ name: 'vell_save_note', args })
  expect((await repeat()).result).toMatchObject({ status: 'already_saved', noteId: 'note:1' })
  store.editProject(initial.id, (p) => {
    p.messages[1].receipts![0].status = 'unknown'
  })
  await expect(repeat()).rejects.toThrow(/核实/)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(live().notes).toHaveLength(2)
})

test('Vell 只能请求恢复同一会话的中断任务，交由用户确认发送', async () => {
  const { registerLauncher } = await import('./approval')
  const open = vi.fn(),
    stop = registerLauncher(open)
  const { store, initial, live, start } = await fixture()
  store.editProject(initial.id, (p) =>
    p.messages.push({
      id: 'prev',
      sessionId: p.sessionId,
      question: '原问题',
      answer: '',
      error: '中断',
      excludeFromHistory: true,
      receipts: [
        { action: 'vell_save_plan', label: '保存计划', status: 'saved', time: 1, key: '1'.repeat(64) },
      ],
    }),
  )
  start()
  const session = actionSession(store, live(), 'task', new AbortController().signal, async () => true)
  try {
    const result = await session.execute({ name: 'vell_resume_task', args: { turn: 1 } })
    expect(result.result).toMatchObject({ status: 'interactive' })
    expect(open).toHaveBeenCalledWith({ id: 'resume-task', projectId: initial.id, messageId: 'prev' })
    await expect(session.execute({ name: 'vell_resume_task', args: { turn: 2 } })).rejects.toThrow(/恢复/)
  } finally {
    stop()
  }
})

test('助手按指定宽高创建、调整和回读画布，越权、裁切或取消时不改动原图', async () => {
  let allow = true
  const { start, live } = await fixture(async () => allow)
  const { run } = start()
  expect(JSON.stringify(listActions({ name: 'vell_edit_diagram' }))).toContain('canvasWidth')
  const created = await run('create_diagram', {
    title: '自定义画布',
    nodes: ['输入', '输出'],
    edges: [{ from: 1, to: 2 }],
    canvasWidth: 760,
    height: 1350,
  })
  expect(created.result).toMatchObject({ canvasWidth: 760, height: 1350 })
  const plotId = created.result.plotId
  const change = { plotId, canvasWidth: 1920, height: 1080, width: 85 }
  expect((await run('edit_diagram', change)).result).toMatchObject({
    status: 'saved',
    canvasWidth: 1920,
    height: 1080,
    widthMm: 85,
  })
  expect((await run('list_visuals', { plotId })).result).toMatchObject({
    items: [{ width: 1920, height: 1080, widthMm: 85 }],
  })
  const previous = JSON.stringify(live().plots)
  await expect(run('edit_diagram', { ...change, canvasWidth: 100 })).rejects.toThrow()
  await expect(run('edit_diagram', { ...change, projectId: 'outside' })).rejects.toThrow()
  allow = false
  expect((await run('export_visual', { plotId, format: 'png_canvas' })).result.status).toBe('cancelled')
  const erase = { ...change, height: 1600, changes: [{ node: 1, remove: true }] }
  expect((await run('edit_diagram', erase)).result.status).toBe('cancelled')
  expect(JSON.stringify(live().plots)).toBe(previous)
})

test('助手新建和续画不弹窗，拒绝越权、无效图和取消移除后重试', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const args = {
    title: '架构',
    width: 1000,
    height: 600,
    drawing:
      'B 10 20 400 300 14 335588 ffffff\nI network 60 80 100 120 6688aa\nT 120 45 22 000000 b 模块\nA 123456 2 160 100 290 100',
  }
  expect(JSON.stringify(listActions({ name: 'vell_draw_diagram' }))).toContain('network')
  await expect(run('draw_diagram', { ...args, projectId: 'other' })).rejects.toThrow()
  await expect(run('draw_diagram', { ...args, drawing: '<svg/>' })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const created = await run('draw_diagram', args)
  expect(ask).not.toHaveBeenCalled()
  expect(created.result).toMatchObject({ status: 'saved', plotId: 'plot:1', nodeCount: 3, edgeCount: 1 })
  await run('edit_diagram', {
    plotId: created.result.plotId,
    changes: [
      { node: 3, label: '修改', color: 'teal' },
      { edge: 1, label: '推理', color: 'coral' },
    ],
  })
  const result = (await run('list_visuals', { kind: 'plot' })).result
  expect(result).toMatchObject({
    items: [
      {
        nodes: [
          { graphic: { kind: 'panel' } },
          { graphic: { kind: 'network' } },
          { label: '修改', graphic: { stroke: '#236757' } },
        ],
        edges: [{ label: '推理', color: 'coral' }],
      },
    ],
  })
  expect(ask).not.toHaveBeenCalled()
  ask.mockResolvedValueOnce(false)
  const remove = { plotId: created.result.plotId, changes: [{ node: 1, remove: true }] }
  expect((await run('edit_diagram', remove)).result.status).toBe('cancelled')
  expect(ask.mock.calls[0][0].destructive).toBe(true)
  expect(live().plots).toHaveLength(1)
  await expect(run('edit_diagram', remove)).rejects.toThrow(/接管|取消/)
})

test('大图经过 MCP 和助手完整写入，分批回读可定位末条折线', async () => {
  const { readFileSync } = await import('node:fs')
  const { createServer } = await import('../mcp/server')
  const { start, live, store } = await fixture()
  const { run } = start()
  const stem = process.env.VELL_TEST_SCENE
  const args = stem
    ? JSON.parse(readFileSync(stem + '.json', 'utf8'))
    : {
        title: '分区',
        width: 1000,
        height: 600,
        drawing: [
          ...Array.from(
            { length: 190 },
            (_, i) =>
              'T ' + (20 + (i % 20) * 48) + ' ' + (20 + Math.floor(i / 20) * 44) + ' 20 112233 r X' + i,
          ),
          'A 222222 2 100 150 500 150 500 430',
        ].join('\n'),
      }
  const server = createServer(store, { projectId: live().id, write: true, privateRecords: false }, () => true)
  const response = (await server({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'vell_draw_diagram', arguments: { projectId: live().id, ...args } },
  })) as unknown as { result: { structuredContent: { nodeCount: number; edgeCount: number } } }
  const { nodeCount, edgeCount } = response.result.structuredContent
  expect(nodeCount).toBeGreaterThan(160)
  expect(edgeCount).toBeGreaterThan(0)
  const created = await run('draw_diagram', { ...args, title: '助手绘制' })
  expect(created.result).toMatchObject({ nodeCount, edgeCount, status: 'saved' })
  const plotId = created.result.plotId
  const found = []
  let itemOffset = 0
  do {
    const result = (await run('list_visuals', { plotId, itemOffset })).result
    const [item] = result.items as { nodes: unknown[]; edges: unknown[]; nextItemOffset: number }[]
    found.push(...item.nodes, ...item.edges)
    itemOffset = item.nextItemOffset
  } while (itemOffset)
  expect(found.length).toBe(nodeCount + edgeCount)
  expect(found.at(-1)).toMatchObject({ edge: edgeCount })
  await run('edit_diagram', {
    plotId,
    changes: [{ edge: edgeCount, waypoints: [[100, 120]], label: '校验完成' }],
  })
  const diagram = live().plots?.find((p) => p.name === '助手绘制')
  expect(diagram?.kind === 'diagram' && diagram.edges.at(-1)).toMatchObject({
    label: '校验完成',
    waypoints: [[100, 120]],
  })
})

test('多光标操作限定项目，拒绝无效选项和过期预览，同一次绘制切换速度不会重复保存', async () => {
  const { store, live, start } = await fixture(async (review) => {
    if (review.title === '修改示意图')
      store.editProject(live().id, (p) => {
        p.plots![0].name = '用户刚刚修改'
      })
    return true
  })
  const { run } = start()
  const args = {
    title: '主干',
    cursors: 3,
    speed: 2,
    nodes: ['输入', '中间', '输出'],
    edges: [
      { from: 1, to: 2 },
      { from: 2, to: 3 },
    ],
  }
  await expect(run('create_diagram', { ...args, cursors: 9 })).rejects.toThrow()
  await expect(run('create_diagram', { ...args, speed: -1 })).rejects.toThrow()
  const saved = await run('create_diagram', args)
  const plotId = saved.result.plotId
  expect((await run('create_diagram', { ...args, cursors: 1, speed: 4 })).result.status).toBe('already_saved')
  expect(live().plots).toHaveLength(1)
  await expect(run('replay_diagram', { plotId: 'plot:99' })).rejects.toThrow()
  await expect(
    run('edit_diagram', { plotId, cursors: 3, changes: [{ node: 1, remove: true }] }),
  ).rejects.toThrow(/已变化/)
  expect(live().plots![0].name).toBe('用户刚刚修改')
})

test('助手查看 LaTeX 文件、章节和引用，取消写入后保留原书目', async () => {
  let allow = true
  const { start } = await fixture(async () => allow)
  const { run } = start()
  expect(JSON.stringify(listActions({ query: 'LaTeX' }))).toContain('vell_save_draft_file')
  const draftId = 'draft:1'
  const fileName = 'refs.bib'
  const text = '@article{alpha,title={Evidence},year=2025}'
  await expect(run('save_draft_file', { projectId: 'outside', draftId, fileName, text })).rejects.toThrow()
  await expect(run('export_draft', { draftId: 'draft:90', format: 'files' })).rejects.toThrow()
  expect((await run('save_draft_file', { draftId, fileName, text })).result.status).toBe('saved')
  await run('save_draft_file', { draftId, fileName: 'methods.tex', text: '\\cite{alpha}' })
  expect(JSON.stringify((await run('search', { query: 'Evidence' })).result)).toContain('refs.bib')
  await expect(run('search', { projectId: 'outside', query: 'Evidence' })).rejects.toThrow()
  expect((await run('export_draft', { draftId, format: 'files' })).result.files).toEqual([
    { name: 'main.tex', main: true },
    { name: fileName, main: false },
    { name: 'methods.tex', main: false },
  ])
  expect((await run('export_draft', { draftId, format: 'bibliography' })).result.entries).toMatchObject([
    { key: 'alpha', title: 'Evidence', uses: [{ file: 'methods.tex' }] },
  ])
  allow = false
  expect(
    (await run('save_draft_file', { draftId, fileName, text: 'changed', expectedText: text })).result.status,
  ).toBe('cancelled')
  expect((await run('export_draft', { draftId, fileName })).result.text).toBe(text)
})

test('助手在同一轮导入、编译与读取 LaTeX，取消和无效文稿不会改动原稿', async () => {
  const tex = '\\title{实测}\n\\begin{document}\n\\section{结果}测量 $x^2$。\n\\end{document}'
  const cancel = await fixture(async () => false)
  expect((await cancel.start().run('save_draft', { tex })).result.status).toBe('cancelled')
  expect(cancel.live().drafts).toHaveLength(1)
  const { start, live } = await fixture()
  const { run } = start()
  const created = await run('save_draft', { tex })
  expect(created.result).toMatchObject({ draftId: 'draft:2', status: 'saved', blocks: 2 })
  const draftId = created.result.draftId
  await expect(run('save_draft', { tex, draftId })).rejects.toThrow(/只能新建/)
  await expect(run('save_draft', { tex: '\\begin{document}' })).rejects.toThrow()
  await expect(run('export_draft', { format: 'markdown', draftId })).rejects.toThrow()
  await expect(run('compile_draft', { draftId: 'draft:100' })).rejects.toThrow()
  const output = (await run('export_draft', { draftId })).result
  expect(output.text).toContain('\\section{结果}')
  expect(output.text).toContain('测量 $x^2$。')
  expect(output.text).not.toContain(live().drafts[0].id)
  expect(live().drafts).toHaveLength(2)
})

test('助手用导出的 LaTeX 修改样式，拒绝跨项目、过期和已取消的替换', async () => {
  let approve = true
  const { start, live } = await fixture(async () => approve)
  const { run } = start()
  const tex = '\\documentclass{article}\n\\begin{document}\nText\n\\end{document}'
  const draftId = (await run('save_draft', { tex })).result.draftId
  const expectedTex = (await run('export_draft', { draftId })).result.text
  expect(expectedTex).toBe(tex)
  const args = {
    draftId,
    expectedTex,
    tex: tex.replace('{article}', '[12pt]{article}').replace('Text', '\\textbf{Text}'),
  }
  await expect(run('save_draft', { ...args, projectId: 'outside' })).rejects.toThrow()
  expect((await run('save_draft', args)).result.status).toBe('saved')
  expect((await run('export_draft', { draftId })).result.text).toBe(args.tex)
  expect(live().drafts[0].versions).toHaveLength(1)
  await expect(run('save_draft', { ...args, tex: tex + '% stale' })).rejects.toThrow(/已变化/)
  approve = false
  expect((await run('save_draft', { draftId, tex, expectedTex: args.tex })).result.status).toBe('cancelled')
  expect((await run('export_draft', { draftId })).result.text).toBe(args.tex)
  expect(live().drafts[0].versions).toHaveLength(1)
})

test('Vell 助手可发现和管理长期记忆，确认使用方式后返回本轮编号，拒绝越权与取消后的重试', async () => {
  for (const action of [
    'vell_save_memory',
    'vell_list_memories',
    'vell_delete_memory',
    'vell_set_memory_pause',
  ])
    expect(JSON.stringify(listActions({ query: '长期记忆' }))).toContain(action)
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  await expect(run('save_memory', { text: '错误项目', projectId: 'hidden' })).rejects.toThrow()
  await expect(run('save_memory', { text: '密码：123', recall: 'always' })).rejects.toThrow()
  await expect(run('save_memory', { text: '偏好', scope: 'pdf:filename' })).rejects.toThrow()
  await expect(run('delete_memory', { memoryId: 'note:1' })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const { result } = await run('save_memory', {
    text: '文献引用使用编号',
    recall: 'relevant',
    scope: 'write',
  })
  expect(result).toMatchObject({ memoryId: 'memory:1', status: 'saved', recall: 'relevant', scope: 'write' })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['使用方式', '相关时使用'])
  expect(ask.mock.calls[0][0].fields).toContainEqual(['适用范围', '写作'])
  const list = await run('list_memories')
  expect(list.privateRead).toBe(true)
  expect(list.result).toMatchObject({ items: [{ id: 'memory:1', recall: 'relevant', scope: 'write' }] })
  const { memoryId } = result
  expect((await run('save_memory', { memoryId, text: '中文撰写', recall: 'always' })).result).toMatchObject({
    status: 'saved',
    recall: 'always',
    scope: 'write',
  })
  ask.mockResolvedValueOnce(false)
  expect((await run('save_memory', { memoryId, text: '中文撰写', scope: 'project' })).result.status).toBe(
    'cancelled',
  )
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['原适用范围', '写作'])
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['适用范围', '整个项目'])
  expect(live().assistantMemories?.[0].scope).toBe('write')
  ask.mockResolvedValueOnce(false)
  expect((await run('delete_memory', { memoryId })).result.status).toBe('cancelled')
  expect(ask.mock.calls.at(-1)?.[0].destructive).toBe(true)
  expect(live().assistantMemories?.[0].text).toBe('中文撰写')
  await expect(run('delete_memory', { memoryId })).rejects.toThrow(/取消/)
})

test('助手确认触发短语后可按原问题查阅，匹配不返回备用短语，取消变更后不重试', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const actions = JSON.stringify(listActions({ query: '触发短语' }))
  expect(actions).toContain('vell_save_memory')
  expect(actions).toContain('vell_list_memories')
  expect(listActions({ name: 'vell_save_memory' })).toMatchObject({
    inputSchema: {
      properties: {
        triggers: {
          type: 'array',
          minItems: 0,
          maxItems: 8,
          items: { type: 'string', minLength: 2, maxLength: 80 },
        },
      },
    },
  })
  const triggers = ['训练批次', 'batch size']
  const text = 'R28 显存不足，调小样本数量。'
  const args = { text, recall: 'relevant', triggers }
  for (const extra of [
    { projectId: 'hidden' },
    { memoryId: 'note:1' },
    { triggers: '训练批次' },
    { triggers: ['字'] },
    { triggers: ['重复', '重复'] },
    { triggers: ['密码：fixture'] },
    { recall: 'manual' },
    { recall: 'always' },
  ])
    await expect(run('save_memory', { ...args, ...extra })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const saved = (await run('save_memory', args)).result
  expect(saved).toMatchObject({ status: 'saved', memoryId: 'memory:1', triggers })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['触发短语', triggers.join('\n')])
  expect((await run('save_memory', args)).result).toMatchObject({ status: 'already_saved', triggers })
  expect(ask).toHaveBeenCalledTimes(1)
  const { memoryId, updated } = saved
  expect((await run('list_memories')).result.items).toMatchObject([{ id: memoryId, text, triggers }])
  const match = async (forQuestion: string) => (await run('list_memories', { forQuestion })).result
  expect((await match('R28 显存')).total).toBe(0)
  expect((await match('R29 训练批次')).total).toBe(0)
  const hit = await match('训练批次怎么定？')
  expect(hit.items).toMatchObject([{ id: memoryId, text }])
  expect(JSON.stringify(hit)).not.toMatch(/triggers|batch size/)
  expect((await match('BATCH SIZE')).total).toBe(1)
  const update = { memoryId, text, expectedUpdated: updated }
  expect((await run('save_memory', update)).result).toMatchObject({ unchanged: true, triggers })
  const clear = (await run('save_memory', { ...update, triggers: [] })).result
  expect(clear).toMatchObject({ status: 'saved', unchanged: false })
  expect(clear).not.toHaveProperty('triggers')
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['触发短语', '恢复按正文匹配'])
  expect((await match('显存')).total).toBe(1)
  await expect(run('save_memory', args)).rejects.toThrow(/已更改|变化/)
  ask.mockResolvedValueOnce(false)
  const edit = { memoryId, text, expectedUpdated: clear.updated, triggers }
  expect((await run('save_memory', edit)).result.status).toBe('cancelled')
  await expect(run('save_memory', { ...edit, triggers: ['样本容量'] })).rejects.toThrow(/取消/)
  expect(live().assistantMemories![0]).not.toHaveProperty('triggers')
})

test('助手匹配长记忆只返回预览，管理查阅可按别名核对触发短语，取消时不返回内容', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const triggers = ['图例位置', 'legend placement']
  const text = 'Keep all figure labels consistent. '.repeat(100)
  const { memoryId } = (await run('save_memory', { text, triggers, recall: 'relevant' })).result
  const args = { forQuestion: '图例位置在哪？' }
  const matched = (await run('list_memories', args)).result
  expect(matched.items).toMatchObject([{ id: memoryId, truncated: true }])
  expect(JSON.stringify(matched)).not.toMatch(/triggers|legend placement/)
  expect((await run('list_memories')).result.items).toMatchObject([
    { id: memoryId, truncated: true, triggers },
  ])
  const actual = live().assistantMemories![0].id
  await expect(run('get_record', { collection: 'memories', id: actual })).rejects.toThrow()
  const detail = (await run('get_record', { collection: 'memories', id: memoryId })).result
  expect(detail).toMatchObject({ id: memoryId, triggers })
  expect(JSON.stringify(detail)).not.toContain(actual)
  ask.mockResolvedValueOnce(false)
  const declined = (await run('list_memories', args)).result
  expect(declined.status).toBe('cancelled')
  expect(JSON.stringify(declined)).not.toMatch(/legend placement|Keep all/)
})

test('助手可关联记忆出处并按本轮别名回查，越权、审批中改动和重复请求不泄漏原始编号', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  const { run, session } = start()
  expect(JSON.stringify(listActions({ query: '记忆出处' }))).toContain('vell_save_memory')
  expect(listActions({ name: 'vell_save_memory' })).toMatchObject({
    inputSchema: { properties: { noteId: {}, runId: {}, sourceQuote: { maxLength: 800 }, unlinkSource: {} } },
  })
  const args = { text: '记忆内容', recall: 'always', noteId: 'note:1' }
  await expect(run('save_memory', { ...args, noteId: 'private-key-123' })).rejects.toThrow()
  await expect(run('save_memory', { ...args, noteId: 'note:2' })).rejects.toThrow()
  await expect(run('save_memory', { ...args, runId: 'note:1' })).rejects.toThrow()
  await session.read('search_project', { query: '原内容' })
  await expect(run('save_memory', args)).rejects.toThrow(/read_project/)
  await session.read('read_project', { id: args.noteId })
  expect(ask).not.toHaveBeenCalled()
  await expect(run('list_memories', { reviewOnly: true, forQuestion: '继续' })).rejects.toThrow()
  await expect(run('list_memories', { reviewOnly: false })).rejects.toThrow()
  const saved = (await run('save_memory', args)).result
  expect(saved).toMatchObject({
    status: 'saved',
    memoryId: 'memory:1',
    sourceStatus: 'current',
    noteId: 'note:1',
  })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['当前内容', '原内容'])
  const replay = (await run('save_memory', args)).result
  expect(replay).toMatchObject({ status: 'already_saved', noteId: 'note:1', memoryId: 'memory:1' })
  const lookup = (await run('list_memories', { forQuestion: '继续' })).result
  expect(lookup.items).toMatchObject([{ id: 'memory:1', sourceStatus: 'current', noteId: 'note:1' }])
  expect(JSON.stringify([saved, lookup, replay])).not.toMatch(/private-key|原内容|version/)
  const id = (lookup.items as Args[])[0].noteId
  expect((await session.read('read_project', { id })).result).toMatchObject({ text: '原内容' })
  ask.mockResolvedValueOnce(false)
  const remove = {
    text: args.text,
    memoryId: saved.memoryId,
    expectedUpdated: saved.updated,
    unlinkSource: true,
  }
  expect((await run('save_memory', remove)).result.status).toBe('cancelled')
  expect(live().assistantMemories?.[0].origin?.id).toBe('private-key-123')
  ask.mockImplementationOnce(async () => {
    store.editProject(live().id, (p) => {
      p.notes[0].text = '内容已改'
    })
    return true
  })
  await expect(run('list_memories', { forQuestion: '继续' })).rejects.toThrow(/已更改|变化/)
})

test('助手多份出处逐个授权检查，全部读过才保存，取消和审批期间第二份变动均不写入', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  store.editProject(live().id, (p) => {
    p.runs.push({
      id: 'private-run',
      name: 'R28',
      created: 1,
      config: 'k=1',
      result: 'MRR=0.315',
      log: '日志',
    })
  })
  const { run, session } = start(live())
  expect(JSON.stringify(listActions({ query: '多份出处' }))).toContain('vell_save_memory')
  expect(listActions({ name: 'vell_save_memory' })).toMatchObject({
    inputSchema: { properties: { sources: { type: 'array', minItems: 1, maxItems: 8 } } },
  })
  const note = { noteId: 'note:1', sourceQuote: '原内容' }
  const trial = { runId: 'run:1', sourceQuote: '0.315' }
  const args = { text: 'R28 对照指标', recall: 'relevant', sources: [note, trial] }
  await session.read('read_project', { id: note.noteId })
  await session.read('search_project', { query: '0.315' })
  await expect(run('save_memory', args)).rejects.toThrow(/read_project.*run:1/)
  for (const ref of [{ runId: 'private-run' }, { noteId: 'run:1' }, { runId: 'run:2' }, { projectId: 'X' }])
    await expect(run('save_memory', { ...args, sources: [note, ref] })).rejects.toThrow()
  await session.read('read_project', { id: trial.runId })
  await expect(
    run('save_memory', { ...args, sources: [note, { ...trial, sourceQuote: '原内容' }] }),
  ).rejects.toThrow(/未在本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  const answer = (await run('save_memory', args)).result
  const refs = [
    { sourceStatus: 'current', noteId: note.noteId, sourceRange: { field: 'text' } },
    { sourceStatus: 'current', runId: trial.runId, sourceRange: { field: 'result' } },
  ]
  expect(answer).toMatchObject({
    status: 'saved',
    memoryId: 'memory:1',
    sourceStatus: 'current',
    sources: refs,
  })
  expect(ask.mock.calls.at(-1)?.[0].fields).toEqual(
    expect.arrayContaining([
      ['摘录原文', '原内容'],
      ['实测原文', '0.315'],
    ]),
  )
  const replay = (await run('save_memory', args)).result
  expect(replay).toMatchObject({ status: 'already_saved', sources: refs })
  expect((await run('list_memories', { forQuestion: 'R29 对照指标' })).result.total).toBe(0)
  expect((await run('list_memories', { forQuestion: '如何选择健康监测的指标？' })).result.total).toBe(0)
  expect((await run('list_memories', { forQuestion: '指标' })).result.total).toBe(1)
  const listed = (await run('list_memories', { forQuestion: 'R28 对照指标' })).result
  expect(listed.items).toMatchObject([{ id: 'memory:1', sources: refs }])
  expect(JSON.stringify([listed, replay, answer])).not.toMatch(/private-|0\.315|原内容|日志|version/)
  for (const source of answer.sources as Args[]) {
    const id = source.runId ?? source.noteId
    expect((await session.read('read_project', { id })).result).toMatchObject({ id })
  }
  expect(live().assistantMemories).toHaveLength(1)
  for (const cancel of [true, false]) {
    const other = await fixture(async () => {
      if (cancel) return false
      other.store.editProject(other.live().id, (p) => {
        p.runs[0].config = 'k=5'
      })
      return true
    })
    other.store.editProject(other.live().id, (p) => {
      p.runs = structuredClone(live().runs)
    })
    const turn = other.start(other.live())
    for (const id of [note.noteId, trial.runId]) await turn.session.read('read_project', { id })
    if (cancel) {
      expect((await turn.run('save_memory', args)).result.status).toBe('cancelled')
      await expect(turn.run('save_memory', { ...args, text: '换个说法' })).rejects.toThrow(/取消/)
    } else await expect(turn.run('save_memory', args)).rejects.toThrow(/已更改|变化/)
    expect(other.live().assistantMemories).toBeUndefined()
  }
})

test.each(['笔记', '实验'])('助手拒绝截断%s出处的编号，读过原文也不能部分保存多份出处', async (kind) => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  store.editProject(live().id, (p) => {
    p.notes[0].text = '本轮参考 R280。'
    p.runs.push({ id: 'r', name: '基线', created: 1, config: '', log: '', result: '结果对应 TKG-42_A，MRR=0.315。' })
  })
  const { run, session } = start(live())
  const note = { noteId: 'note:1', sourceQuote: '参考 R280' }
  const trial = { runId: 'run:1', sourceQuote: '对应 TKG-42_A' }
  const args = { text: '基线实测 MRR 为 0.315', recall: 'relevant', sources: [note, trial] }
  await session.read('read_project', { id: note.noteId })
  await expect(run('save_memory', args)).rejects.toThrow(/read_project.*run:1/)
  await session.read('read_project', { id: trial.runId })
  const sources =
    kind === '笔记'
      ? [{ ...note, sourceQuote: '参考 R28' }, trial]
      : [note, { ...trial, sourceQuote: '对应 TKG-42' }]
  await expect(run('save_memory', { ...args, sources })).rejects.toThrow(/完整的编号/)
  expect(ask).not.toHaveBeenCalled()
  expect(live().assistantMemories).toBeUndefined()
  expect((await run('save_memory', args)).result.status).toBe('saved')
  expect(ask).toHaveBeenCalledTimes(1)
  expect(live().assistantMemories).toHaveLength(1)
  expect((await run('list_memories', { forQuestion: 'R28 MRR' })).result.total).toBe(0)
  expect((await run('list_memories', { forQuestion: 'TKG-42 MRR' })).result.total).toBe(0)
  expect((await run('list_memories', { forQuestion: 'R280 TKG-42_A MRR' })).result.total).toBe(1)
})

test('读过同文的预期、论文值、解释和日志，仍须定位到实测字段才能关联记忆', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  const runId = 'run:1'
  const value = 'MRR=0.347'
  const expected = value + '9' + '期'.repeat(7300)
  store.editProject(live().id, (p) => {
    p.runs.push({
      id: 'measured', name: 'R28', created: 1, config: '', expected,
      result: value, reported: value, interpretation: value, log: value,
    })
  })
  const { run, session } = start(live())
  const save = (sourceQuote?: string) =>
    run('save_memory', { text: '保存基线结果', runId, ...(sourceQuote && { sourceQuote }) })
  const read = (offset: number) => session.read('read_project', { id: runId, offset })
  await read(0)
  const at = ('状态 · 已记录\n预期 · ' + expected + '\n论文报告值 · ' + value + '\n结果 · ').length
  await read(at + value.length)
  await expect(save(value)).rejects.toThrow(/未在本轮读到/)
  await expect(save()).rejects.toThrow(/read_project/)
  await read(at + 1)
  await expect(save(value)).rejects.toThrow(/未在本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  await read(at)
  expect((await save(value)).result).toMatchObject({
    status: 'saved', sourceRange: { field: 'result', start: 0, end: value.length },
  })
  expect(ask).toHaveBeenCalledTimes(1)
})

test('脱敏行和 CRLF 改变读回偏移，仍只认可实测字段中可见的连续原文', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  const value = '🌿 实测\r\nMRR=0.347'
  const hidden = 'token=fixture-secret'
  const result = hidden + '\r\n' + value
  store.editProject(live().id, (p) => {
    p.runs.push({
      id: 'measured', name: 'R28', created: 1, config: hidden, expected: '🌿 实测', result, log: '',
    })
  })
  const { run, session } = start(live())
  const runId = 'run:1'
  const read = await session.read('read_project', { id: runId })
  expect(JSON.stringify(read)).not.toContain('fixture-secret')
  const save = (sourceQuote: string) => run('save_memory', { text: '保存结果', runId, sourceQuote })
  await expect(save('fixture-secret')).rejects.toThrow(/未在本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  expect((await save(value.replace('\r\n', '\n'))).result).toMatchObject({
    status: 'saved', sourceRange: { field: 'result', start: hidden.length + 2, end: result.length },
  })
})

test('网页标题和摘录同文时必须读到摘录，不能只读到标题就引用', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  const quote = '样本总数为 120'
  store.editProject(live().id, (p) => {
    p.notes[0].text = '草'.repeat(6960)
    p.notes[0].web = {
      id: 'web', title: quote, url: 'https://example.org/' + 'x'.repeat(80), quote,
      authors: '', year: '', doi: '', accessed: '2026-12-31',
    }
  })
  const { run, session } = start(live())
  const noteId = 'note:1'
  const save = () => run('save_memory', { text: '记住样本数', noteId, sourceQuote: quote })
  const first = await session.read('read_project', { id: noteId })
  expect(first.result).toMatchObject({ text: expect.stringContaining(quote) })
  await expect(save()).rejects.toThrow(/未在本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  await session.read('read_project', { id: noteId, offset: 7000 })
  expect((await save()).result).toMatchObject({ status: 'saved', sourceRange: { field: 'web' } })
})

test('助手关联的记忆摘录只能来自本轮已读取的连续片段，拒绝跨缺口拼接和错误来源', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  store.editProject(live().id, (p) => {
    p.notes[0].text = 'a'.repeat(6998) + '观察结果为二十四。' + 'b'.repeat(100)
    p.notes.push({ id: 'another', text: '观察结果为二十四。', modified: 1 })
  })
  const { run, session } = start(live())
  const save = () => run('save_memory', { noteId: 'note:1', sourceQuote: '观察结果为二十四。', text: '用新参数' })
  await session.read('read_project', { id: 'note:2' })
  await expect(save()).rejects.toThrow(/read_project/)
  await session.read('read_project', { id: 'note:1', offset: 7001 })
  await session.read('read_project', { id: 'note:1', offset: 0 })
  await expect(save()).rejects.toThrow(/本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  await session.read('read_project', { id: 'note:1', offset: 7000 })
  const saved = (await save()).result
  expect(saved).toMatchObject({ status: 'saved', sourceRange: { field: 'text', start: 6998, end: 7007 } })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['摘录原文', '观察结果为二十四。'])
  expect(JSON.stringify(saved)).not.toContain('观察结果')
  expect((await save()).result).toMatchObject({ status: 'already_saved', sourceRange: { start: 6998 } })
  expect(ask).toHaveBeenCalledTimes(1)
  expect(live().assistantMemories).toHaveLength(1)
})

test('原文即使仍在修改后的笔记中也要重读，助手不能用猜测的凭据片段申请关联', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { session, run } = start()
  const noteId = 'note:1'
  const input = { noteId, sourceQuote: '原内容', text: '保留研究结论' }
  await session.read('read_project', { id: noteId })
  const text = '原内容仍保留\n密码: fixture-secret'
  await run('save_note', { noteId, text })
  expect(live().notes[0].text).toBe(text)
  ask.mockClear()
  await expect(run('save_memory', input)).rejects.toThrow(/read_project/)
  const refreshed = await session.read('read_project', { id: noteId })
  expect(JSON.stringify(refreshed.result)).not.toContain('fixture-secret')
  await expect(run('save_memory', { ...input, sourceQuote: 'fixture-secret' })).rejects.toThrow(/未在本轮读到/)
  expect(ask).not.toHaveBeenCalled()
  const result = (await run('save_memory', input)).result
  expect(result).toMatchObject({ status: 'saved', sourceRange: { field: 'text', start: 0, end: 3 } })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['选段上下文', '原内容仍保留'])
  expect(JSON.stringify([ask.mock.calls[0][0], result])).not.toContain('fixture-secret')
})

test('助手只在核对清单返回可读选段位置，先读回再重新关联，审批中变动则中止', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live, store } = await fixture(ask)
  const { run, session } = start()
  const noteId = 'note:1'
  expect(JSON.stringify(listActions({ query: '找回选段' }))).toContain('vell_list_memories')
  expect(JSON.stringify(listActions({ name: 'vell_list_memories' }))).toContain('readOffset')
  const input = { noteId, sourceQuote: '原内容', text: '保留研究结论', recall: 'always' }
  await session.read('read_project', { id: noteId })
  const saved = (await run('save_memory', input)).result
  const before = '密码: synthetic-hidden-line\r\n' + '其他研究资料\r\n'.repeat(1100) + '现行方案\r\n'
  await run('save_note', { noteId, text: before + '原内容' })
  const list = () => run('list_memories', { reviewOnly: true })
  await expect(run('list_memories', { projectId: 'other', reviewOnly: true })).rejects.toThrow()
  expect(JSON.stringify((await run('list_memories')).result)).not.toMatch(/reviewRange|readOffset/)
  const page = (await list()).result
  expect(JSON.stringify(page)).not.toMatch(/原内容|synthetic|quoteKey|private-key/)
  expect(page.items).toMatchObject([{ sourceStatus: 'changed', noteId, reviewRange: {
    field: 'text', start: before.length, end: before.length + 3,
  } }])
  const { id: memoryId, updated: expectedUpdated, readOffset: offset } = page.items[0]
  expect(offset).toBeGreaterThan(7000)
  const update = { ...input, memoryId, expectedUpdated }
  await expect(run('save_memory', update)).rejects.toThrow(/read_project/)
  await session.read('read_project', { id: noteId })
  await expect(run('save_memory', update)).rejects.toThrow(/未在本轮读到/)
  const read = await session.read('read_project', { id: noteId, offset })
  expect(JSON.stringify(read.result)).toContain('原内容')
  expect((await run('save_memory', update)).result).toMatchObject({
    memoryId: saved.memoryId, sourceStatus: 'current', sourceRange: page.items[0].reviewRange,
  })
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['选段上下文', '现行方案\n原内容'])
  await run('save_note', { noteId, text: '密码: 原内容' })
  const hidden = (await list()).result.items[0]
  expect(hidden.sourceStatus).toBe('changed')
  expect(hidden).not.toHaveProperty('readOffset')
  expect(hidden).not.toHaveProperty('reviewRange')
  ask.mockImplementationOnce(async () => {
    store.editProject(live().id, (p) => { p.notes[0].text = '其他正文' })
    return true
  })
  await expect(list()).rejects.toThrow(/变化|已更改/)
})

test('本会话暂停和恢复记忆需确认，重复调用与中途撤销不会误报或更改长期设置', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const { memoryId } = (await run('save_memory', { text: '正文用中文', recall: 'always' })).result
  const pause = (paused: boolean) => run('set_memory_pause', { memoryId, paused })
  await expect(run('set_memory_pause', { memoryId, paused: 'false' })).rejects.toThrow()
  await expect(run('set_memory_pause', { memoryId: 'note:1', paused: true })).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(1)
  expect((await pause(true)).result).toMatchObject({ status: 'saved', memoryId, paused: true })
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['原记忆', '正文用中文'])
  expect(ask.mock.calls.at(-1)?.[0].description).toContain('新对话按原设置使用')
  expect((await pause(true)).result).toMatchObject({ status: 'already_saved', paused: true })
  expect(ask).toHaveBeenCalledTimes(2)
  expect((await pause(false)).result).toMatchObject({ status: 'saved', paused: false })
  expect((await pause(true)).result).toMatchObject({ status: 'saved', paused: true })
  expect((await run('list_memories')).result.items).toMatchObject([{ id: memoryId, paused: true }])
  ask.mockResolvedValueOnce(false)
  expect((await pause(false)).result.status).toBe('cancelled')
  await expect(pause(false)).rejects.toThrow(/取消/)
  expect(live().assistantMemories?.[0]).toMatchObject({ paused: true, recall: 'always' })
})

test('中断后重复暂停或保存只返回原操作状态，取消核对后不附带当前记忆设置', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live, store } = await fixture(ask)
  const { run } = start()
  const { memoryId } = (await run('save_memory', { text: '原文偏好', recall: 'relevant' })).result
  const save = { memoryId, text: '写作偏好' }
  const pause = { memoryId, paused: true }
  await run('save_memory', save)
  await run('set_memory_pause', pause)
  store.editProject(live().id, (p) => {
    const item = p.assistantMemories![0]
    item.triggers = ['新触发短语']
    item.origin = { id: p.notes[0].id, kind: 'note', version: '0000000000000000' }
    item.updated++
    p.messages[0].busy = false
    p.messages.push({ ...p.messages[0], id: 'resume', busy: true })
  })
  const resumed = actionSession(store, live(), 'resume', new AbortController().signal, ask)
  ask.mockResolvedValueOnce(false)
  const read = await resumed.execute({ name: 'vell_list_memories', args: { reviewOnly: true } })
  expect(read.result.status).toBe('cancelled')
  for (const [name, args] of [['vell_save_memory', save], ['vell_set_memory_pause', pause]] as const) {
    const reply = await resumed.execute({ name, args })
    expect(reply.result).toEqual({ status: 'already_saved', memoryId, message: expect.any(String) })
  }
  expect(ask).toHaveBeenCalledTimes(4)
  expect(live().assistantMemories?.[0].triggers).toEqual(['新触发短语'])
})

test('助手删除记忆后当轮重新查阅为空，旧编号无法继续修改', async () => {
  const { start, live } = await fixture()
  const { run } = start()
  const { memoryId } = (await run('save_memory', { text: '原记忆', recall: 'always' })).result
  expect((await run('delete_memory', { memoryId })).result).toMatchObject({ deleted: true, status: 'saved' })
  expect(live().assistantMemories).toEqual([])
  expect((await run('list_memories')).result.items).toEqual([])
  await expect(run('save_memory', { memoryId, text: '已删除' })).rejects.toThrow()
})

test('助手分页查看长记忆时，预览保留对应条目的范围和暂停状态', async () => {
  const { start } = await fixture()
  const { run } = start()
  await run('save_memory', { text: '短记忆' })
  const text = 'Keep all reference labels consistent. '.repeat(100)
  const { memoryId, updated } = (await run('save_memory', { text, recall: 'always', scope: 'write' })).result
  await run('set_memory_pause', { memoryId, paused: true })
  const list = (await run('list_memories', { offset: 1 })).result
  expect(list.items).toMatchObject([
    { id: memoryId, updated, scope: 'write', recall: 'always', paused: true, truncated: true },
  ])
  expect(JSON.stringify(list)).not.toContain(text.trim())
})

test('助手可发现数值分歧、逐页核对及暂停，拒绝跨项目与取消后的结果', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start } = await fixture(ask)
  const { run } = start()
  expect(JSON.stringify(listActions({ query: '数值分歧' }))).toContain('vell_list_memories')
  const review = { reviewOnly: true, limit: 1 }
  const match = { forQuestion: 'R28 MRR' }
  await expect(run('list_memories', { ...review, projectId: 'other' })).rejects.toThrow()
  const long = 'R28 MRR=0.347。' + 'experiment '.repeat(305).trim()
  const first = (await run('save_memory', { recall: 'always', text: long })).result
  const second = (await run('save_memory', { recall: 'always', text: 'R28 MRR=0.821' })).result
  expect((await run('list_memories', match)).result).toMatchObject({ total: 0, items: [] })
  const page = (await run('list_memories', review)).result
  expect(page).toMatchObject({
    items: [{ id: first.memoryId, updated: first.updated, truncated: true, conflictingMetrics: ['MRR'] }],
    total: 2, nextOffset: 1,
  })
  expect(JSON.stringify(page)).not.toContain('0.821')
  expect((await run('list_memories', { ...review, offset: page.nextOffset })).result.items).toMatchObject([
    { id: second.memoryId, updated: second.updated, conflictingMetrics: ['MRR'] },
  ])
  const pause = { memoryId: second.memoryId, expectedUpdated: second.updated, paused: true }
  expect((await run('set_memory_pause', pause)).result).toMatchObject({ status: 'saved', paused: true })
  const resumed = (await run('list_memories', match)).result
  expect(resumed).toMatchObject({ total: 1, items: [{ id: first.memoryId }] })
  expect(JSON.stringify(resumed)).not.toMatch(/0\.821|conflictingMetrics/)
  await run('set_memory_pause', { ...pause, paused: false })
  ask.mockResolvedValueOnce(false)
  const denied = await run('list_memories', review)
  expect(denied.result.status).toBe('cancelled')
  expect(JSON.stringify(denied)).not.toMatch(/0\.347|0\.821|conflictingMetrics/)
  await expect(run('list_memories', review)).rejects.toThrow(/取消/)
})

test('助手可按模块和问题匹配记忆，沿用原编号，切换模块后不能继续查阅', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live, store } = await fixture(ask)
  const { run } = start()
  expect(JSON.stringify(listActions({ query: '匹配记忆' }))).toContain('vell_list_memories')
  const args = { forQuestion: '怎样处理英文缩写？' }
  await run('save_memory', { text: '缩写仅手动' })
  await run('save_memory', { text: '写作要求', recall: 'always', scope: 'write' })
  const { memoryId } = (await run('save_memory', { text: '首次出现缩写写全称', recall: 'relevant' })).result
  const list = (await run('list_memories', args)).result
  expect(list).toMatchObject({ module: 'home', total: 1, items: [{ id: memoryId, recall: 'relevant' }] })
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['匹配问题', args.forQuestion])
  expect(JSON.stringify(list)).not.toMatch(/缩写仅手动|写作要求|怎样处理/)
  await expect(run('list_memories', { forQuestion: '  ' })).rejects.toThrow()
  await expect(run('list_memories', { ...args, scope: 'write' })).rejects.toThrow()
  ask.mockImplementationOnce(async () => {
    store.editProject(live().id, (p) => {
      p.view = 'write'
    })
    return true
  })
  await expect(run('list_memories', args)).rejects.toThrow(/模块|变化/)
  await expect(run('list_memories', { reviewOnly: true })).rejects.toThrow(/模块|变化/)
  await expect(run('get_record', { collection: 'memories', id: memoryId })).rejects.toThrow(/模块|变化/)
})

test('当前记忆的多份出处能按本轮偏移一次核对正文、PDF 摘录和实测，不把原文附在列表中', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, live } = await fixture(ask)
  const note = '修订后🌿\r\n纳入验证组'
  const pdf = 'Partial replication'
  const measured = 'MRR=0.327'
  const hidden = 'token=private-fixture-' + 'x'.repeat(4200) + '\r\n'
  const paragraph = hidden + '前文共计十组\r\n'.repeat(1400)
  const citation = { paperId: 'private-paper', page: 7, quote: '原文段落'.repeat(300) + pdf }
  store.editProject(live().id, (p) => {
    p.papers.push(createPaper(citation.paperId, 'private.pdf', 123))
    p.notes[0].text = paragraph + note
    p.notes.push({ id: 'pdf-note', text: paragraph, source: citation, modified: 1 })
    p.runs.push({
      id: 'private-run', name: '基线', created: 1, config: paragraph, expected: measured,
      result: hidden + '结果记录\r\n'.repeat(1700) + measured, log: '',
    })
    for (let i = 0; i < 10; i++) saveMemory(p, { text: '手动项 ' + i })
    saveMemory(p, {
      text: '基线复核', recall: 'always', sources: [
        { noteId: p.notes[0].id, sourceQuote: note },
        { noteId: 'pdf-note', sourceQuote: pdf },
        { runId: 'private-run', sourceQuote: measured },
      ],
    })
  })
  const { run, session } = start(live())
  await expect(run('list_memories', { projectId: 'unauthorized' })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const matches = (await run('list_memories', { forQuestion: '核对基线' })).result.items
  expect(matches).toMatchObject([{ id: 'memory:11', sourceStatus: 'current', sources: [
    { noteId: 'note:1', sourceRange: { field: 'text', start: paragraph.length } },
    { noteId: 'note:2', paperId: 'paper:1', page: 7, sourceRange: { field: 'pdf', start: citation.quote.indexOf(pdf) } },
    { runId: 'run:1', sourceRange: { field: 'result' } },
  ] }])
  expect(JSON.stringify(matches)).not.toMatch(/private|修订后|Partial|0\.327|reviewRange|quoteKey/)
  const page = (await run('list_memories', { offset: 10, limit: 1 })).result.items
  expect(page).toEqual(matches)
  for (const key of [{ id: matches[0].id }, { index: 10 }]) {
    const row = (await run('get_record', { collection: 'memories', ...key })).result
    expect(row).toEqual(matches[0])
  }
  for (const [i, source] of matches[0].sources.entries()) {
    const offset = source.readOffset
    expect(offset).toBeGreaterThan(7000)
    const id = source.noteId ?? source.runId
    const read = await session.read('read_project', { id, offset })
    expect(JSON.stringify(read.result)).not.toContain('private')
    expect(read.result).toMatchObject({ id, offset, text: expect.stringContaining([
      note.replace('\r\n', '\n'), 'paper:1 · 第 7 页 · ' + citation.quote, '结果记录\n' + measured,
    ][i]) })
    if (i === 1) expect(read.sources).toEqual([citation])
  }
  ask.mockResolvedValueOnce(false)
  const cancelled = (await run('list_memories')).result
  expect(cancelled.status).toBe('cancelled')
  expect(cancelled).not.toHaveProperty('items')
  await expect(run('list_memories')).rejects.toThrow(/取消/)
})

test('正文与 PDF 原句相同，助手须读到对应字段，按记忆返回的位置确认打开，取消或变动不读文件', async () => {
  const papers = await import('../mcp/papers')
  const paperId = 'private-file'
  const quote = '只保留最终评测结果'
  const source = { paperId, page: 3, quote, start: 30, end: 30 + quote.length }
  const target = { noteId: 'note:1', view: 'pdf', paperId: 'paper:1', page: 3 }
  const io = vi.spyOn(papers, 'pages').mockResolvedValue({
    paperId, total: 5, pages: [{ page: 3, text: ' '.repeat(30) + quote, lines: undefined }],
  })
  try {
    expect(JSON.stringify(listActions({ query: '记忆出处' }))).toContain('vell_open')
    expect(listActions({ name: 'vell_open' })).toMatchObject({
      inputSchema: { properties: { noteId: { type: 'string' } } },
    })
    for (const scenario of ['cancel', 'change', 'open']) {
      const ask = vi.fn<Ask>(async () => true)
      const { start, store, live } = await fixture(ask)
      store.editProject(live().id, (p) => {
        p.papers.push(createPaper(paperId, 'private-paper.pdf', 50))
        p.notes[0].text = quote + '\n' + '样本'.repeat(4100)
        p.notes[0].source = source
      })
      const { session, run } = start(live())
      const input = { noteId: target.noteId, sourceQuote: quote, sourceField: 'pdf' }
      const save = () => run('save_memory', { text: '评测设置', sources: [input] })
      const first = await session.read('read_project', { id: target.noteId })
      expect(first.result).toMatchObject({ text: expect.stringContaining(quote) })
      await expect(save()).rejects.toThrow(/未在本轮读到/)
      expect(ask).not.toHaveBeenCalled()
      await session.read('read_project', { id: target.noteId, offset: 8000 })
      const saved = (await save()).result
      expect(saved).toMatchObject({ status: 'saved', sourceRange: { field: 'pdf' }, paperId: 'paper:1', page: 3 })
      const [{ noteId, paperId: alias, page }] = (await run('list_memories')).result.items
      const args = { noteId, paperId: alias, page, view: 'pdf' }
      expect(args).toEqual(target)
      for (const invalid of [{ noteId: 'note:2' }, { page: 2 }, { paperId }, { projectId: 'other' }])
        await expect(run('open', { ...args, ...invalid })).rejects.toThrow()
      const original = live().view
      ask.mockImplementationOnce(async (request) => {
        expect(request.fields).toContainEqual(['摘录', quote])
        if (scenario === 'change') store.editProject(live().id, (p) => {
          p.notes[0].source = { ...source, start: 80, end: 80 + quote.length }
        })
        return scenario !== 'cancel'
      })
      if (scenario === 'open') {
        const response = await run('open', args)
        expect(response.result).toEqual({ ...target, status: 'opened' })
        expect(response.sources).toBeUndefined()
        expect(live().focus).toEqual(source)
        expect(live().returnTo).toBe(original)
        expect(io).toHaveBeenCalledTimes(1)
      } else {
        if (scenario === 'cancel') {
          expect((await run('open', args)).result.status).toBe('cancelled')
          await expect(run('open', args)).rejects.toThrow(/取消/)
        } else await expect(run('open', args)).rejects.toThrow(/变化/)
        expect(io).not.toHaveBeenCalled()
        expect(live().view).toBe(original)
      }
    }
  } finally {
    io.mockRestore()
  }
})

test('PDF 摘录接近单次上限时完整读回，超过上限只定位所选原句', async () => {
  const { start, store, live } = await fixture()
  const sentence = '在测试集复核'
  const sources = [6998, 9200].map((length, index) => ({
    paperId: 'paper-file', page: index + 1, quote: '段'.repeat(length - sentence.length) + sentence,
  }))
  store.editProject(live().id, (p) => {
    p.papers.push(createPaper('paper-file', '文献.pdf', 123))
    p.notes = sources.map((source, i) => ({ id: 'n' + i, text: '笔记', source, modified: 1 }))
    saveMemory(p, {
      text: '核对两页的验证结果',
      sources: p.notes.map(({ id }) => ({ noteId: id, sourceQuote: sentence })),
    })
  })
  const { run, session } = start(live())
  const [row] = (await run('list_memories')).result.items
  for (const [i, source] of row.sources.entries()) {
    const read = await session.read('read_project', { id: source.noteId, offset: source.readOffset })
    expect(read.result).toMatchObject({ text: expect.stringContaining(sentence) })
    expect(read.sources).toEqual(i === 0 ? [sources[0]] : undefined)
  }
})

test('被遮蔽的当前记忆选段和整条记录都不提供读回偏移，避免定位到同名占位符', async () => {
  const { start, store, live } = await fixture()
  store.editProject(live().id, (p) => {
    const noteId = p.notes[0].id
    p.notes[0].text = '密码: 隐藏选段疑似凭据\r\n公开资料'
    saveMemory(p, { noteId, text: '验证标志', sourceQuote: '隐藏选段' })
    saveMemory(p, { noteId, text: '与替换提示重合', sourceQuote: '疑似凭据' })
    saveMemory(p, { noteId, text: '整条记录' })
    saveMemory(p, { noteId, text: '可见内容', sourceQuote: '公开资料' })
  })
  const { run, session } = start(live())
  const rows = (await run('list_memories')).result.items
  expect(rows).toHaveLength(4)
  for (const row of rows.slice(0, 3)) expect(row).not.toHaveProperty('readOffset')
  expect(rows[3]).toMatchObject({ noteId: 'note:1', readOffset: 0 })
  const read = await session.read('read_project', { id: rows[3].noteId, offset: rows[3].readOffset })
  expect(JSON.stringify([rows, read])).not.toContain('隐藏选段')
})

test('助手匹配长记忆时保留原条目编号和设置，不能使用筛选后的下标查阅', async () => {
  const { start } = await fixture()
  const { run, session } = start()
  await session.read('read_project', { id: 'note:1' })
  await run('save_memory', { text: '手动选择' })
  const text = 'Keep all reference labels consistent. '.repeat(100).trim()
  const { memoryId, updated } = (
    await run('save_memory', { text, recall: 'always', noteId: 'note:1', sourceQuote: '内容' })
  ).result
  const list = (await run('list_memories', { forQuestion: '参考文献' })).result
  expect(list.items).toMatchObject([
    {
      id: memoryId, updated, recall: 'always', paused: false, truncated: true,
      sourceStatus: 'current', noteId: 'note:1',
      sourceRange: { field: 'text', start: 1, end: 3 }, readOffset: 0,
    },
  ])
  expect(list.items[0]).not.toHaveProperty('index')
  expect(JSON.stringify(list)).not.toMatch(/private-key-123|原内容|手动选择/)
  expect(
    JSON.stringify((await run('get_record', { collection: 'memories', id: memoryId })).result),
  ).toContain('Keep all reference')
})

test('同一任务再次修改记忆时按现有内容和范围判断，改回先前版本要再确认，不能误报已存', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const { memoryId } = (await run('save_memory', { text: '原始要求', recall: 'always' })).result
  const first = { memoryId, text: '完整表述', scope: 'write' }
  await run('save_memory', first)
  await run('save_memory', { memoryId, text: '其他表述' })
  const back = (await run('save_memory', first)).result
  expect(back).toMatchObject({ status: 'saved', scope: 'write' })
  expect(ask.mock.calls.at(-1)?.[0].fields).toContainEqual(['原记忆', '其他表述'])
  expect(live().assistantMemories![0].text).toBe('完整表述')
  const duplicate = (await run('save_memory', first)).result
  expect(duplicate).toMatchObject({
    status: 'already_saved',
    memoryId,
    updated: back.updated,
    scope: 'write',
  })
  expect(ask).toHaveBeenCalledTimes(4)
  await run('save_memory', { ...first, scope: 'project' })
  ask.mockResolvedValueOnce(false)
  expect((await run('save_memory', first)).result.status).toBe('cancelled')
  expect(live().assistantMemories![0].scope).toBeUndefined()
  await expect(run('save_memory', first)).rejects.toThrow(/取消/)
})

test('已删除或已被改写的记忆不会让原创建请求返回失效编号或自动重建', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const create = { text: '默认偏好' }
  const { memoryId } = (await run('save_memory', create)).result
  await run('save_memory', { memoryId, text: '新偏好' })
  await expect(run('save_memory', create)).rejects.toThrow(/变化|更改/)
  await run('delete_memory', { memoryId })
  await expect(run('save_memory', create)).rejects.toThrow(/移除|找不到|删除|更改/)
  expect(ask).toHaveBeenCalledTimes(3)
  expect(live().assistantMemories).toEqual([])
})

test('助手可以用查阅时的记忆版本编辑，旧版本不能改写、暂停或删除', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, live } = await fixture(ask)
  const { run } = start()
  const { memoryId, updated } = (await run('save_memory', { text: '修订前', recall: 'always' })).result
  const current = { memoryId, expectedUpdated: updated }
  const next = (await run('save_memory', { ...current, text: '修订后' })).result
  expect(next).toMatchObject({ status: 'saved', memoryId, unchanged: false })
  expect(next.updated).not.toEqual(updated)
  for (const [name, args] of [
    ['save_memory', { ...current, text: '覆盖新偏好' }],
    ['delete_memory', current],
    ['set_memory_pause', { ...current, paused: true }],
  ] as const) {
    expect(JSON.stringify(listActions({ name: 'vell_' + name }))).toContain('expectedUpdated')
    await expect(run(name, args)).rejects.toThrow(/已更改/)
  }
  await expect(run('save_memory', { expectedUpdated: updated, text: '误新建' })).rejects.toThrow()
  expect(ask).toHaveBeenCalledTimes(2)
  const fresh = { memoryId, expectedUpdated: next.updated }
  const saved = (await run('save_memory', { ...fresh, text: '修订后' })).result
  expect(saved).toMatchObject({ unchanged: true, updated: next.updated })
  expect((await run('set_memory_pause', { ...fresh, paused: true })).result.paused).toBe(true)
  expect((await run('delete_memory', fresh)).result.deleted).toBe(true)
  expect(live().assistantMemories).toEqual([])
})

test.each(['“检索原文”', 'R28 MRR'])('智能检索本地扫描 %s 时关闭工具，直接查阅和操作都拒绝返回片段', async (query) => {
  const { start, store, initial, live } = await fixture()
  store.editProject(initial.id, (p) => {
    for (let i = 0; i < 130; i++)
      p.notes.push({ id: 'other-' + i, text: '附录', modified: 1 })
    p.notes.push({ id: 'last', text: '检索原文 R28 MRR', modified: 1 })
  })
  const { session, run } = start(live())
  const args = { query, kind: 'note' }
  expect((await run('search', args)).result.items).toHaveLength(1)
  const reading = session.read('search_project', args)
  const action = run('search', args)
  store.edit((w) => { w.settings.tools = false })
  await Promise.all([reading, action].map((request) => expect(request).rejects.toThrow(/授权/)))
  await expect(session.read('search_project', args)).rejects.toThrow(/授权/)
})

test('未配置向量服务时自动回退到关键词检索，途中关闭工具不交付结果', async () => {
  const ask = vi.fn<Ask>(async () => true)
  const { start, store, initial, live } = await fixture(ask)
  store.editProject(initial.id, (p) => {
    p.notes[0].text = '分桶采样可降低冗余。'
    for (let i = 0; i < 130; i++)
      p.notes.push({ id: 'other-' + i, text: '附录', modified: 1 })
  })
  const { run } = start(live())
  const find = () => run('search', { mode: 'auto', kind: 'note', query: '为什么进行分桶采样？' })
  const search = await import('../search/keywordSearch')
  const { keywordSearch } = search
  const scan = vi.spyOn(search, 'keywordSearch')
  vi.stubGlobal('isTauri', true)
  vi.stubGlobal('localStorage', { getItem: () => null })
  try {
    expect((await find()).result).toMatchObject({
      mode: 'keywords', status: 'fallback', items: [{ id: 'note:1', snippet: '分桶采样可降低冗余。' }],
    })
    // The real scan yields after 128 passages. Revoke before its continuation.
    scan.mockImplementationOnce((query, rows, check) => {
      const pending = keywordSearch(query, rows, check)
      store.edit((w) => {
        w.settings.tools = false
      })
      return pending
    })
    await expect(find()).rejects.toThrow(/授权/)
    expect(ask).not.toHaveBeenCalled()
  } finally {
    scan.mockRestore()
    vi.unstubAllGlobals()
  }
})
