import { expect, test, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { currentProject, emptyWorkspace, type Message } from '../../shared/model'
import { conversationPlan, contextWindow, currentContext } from './conversation'
import { decodeManifest, manifest } from '../backup/shared'
import { agentReads } from './agentReads'
import { turnMemories } from './turnMemories'
import { TaskAliases } from '../actions/aliases'
import { readAction } from '../actions/reads'
import { historySources, staleReads, type HistoryGrant } from './historySources'
import { permittedHistory, saveMemory } from './memories'
import { projectTool } from './projectTools'
import { applyEvent, type Event } from './taskEvents'
import { recoverSession } from '../workspace/projectRecovery'
import { workspaceStore } from '../workspace/useWorkspace'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))
vi.mock('../workspace/useWorkspace', () => ({ workspaceStore: { get: vi.fn() } }))

test('查阅授权期间撤权或修改命中笔记，普通搜索不会发送旧候选，未命中笔记变化不拦截', async () => {
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  try {
    for (const edited of [0, 1, 'revoked'] as const) {
      const data = emptyWorkspace()
      const p = currentProject(data)
      p.notes.push({ id: 'a', text: '实测 MRR=0.347', modified: 1 }, { id: 'b', text: '无关', modified: 1 })
      const live = structuredClone(p)
      live.messages.push({ id: 'task', question: '测试', answer: '', sessionId: p.sessionId, busy: true })
      data.projects = [live]
      vi.mocked(workspaceStore.get).mockReturnValue({ status: 'ready', data })
      const read = agentReads({
        project: p,
        currentProject: () => live,
        access: {
          history: new Set(),
          scopedHistory: false,
          historyCurrent: () => true,
          authorize: async () => {
            if (edited === 'revoked') data.settings.tools = false
            else live.notes[edited].text = '已更正'
            return true
          },
          remember: vi.fn(),
        },
        signal: new AbortController().signal,
        anchors: [],
        locations: [],
        change: vi.fn(),
        progress: vi.fn(),
        stop: vi.fn(),
      })
      await read.process({
        id: 'call',
        taskId: 'task',
        sessionId: p.sessionId,
        projectId: p.id,
        type: 'workspace_call',
        name: 'search_project',
        arguments: { kind: 'note', query: 'MRR' },
      })
      const reply = vi.mocked(invoke).mock.calls.at(-1)![1]
      expect(reply).toMatchObject({ ok: edited === 1 })
      expect(JSON.stringify(reply).includes('0.347')).toBe(edited === 1)
      expect(read.historyRecords()).toHaveLength(edited === 1 ? 1 : 0)
    }
  } finally {
    vi.mocked(workspaceStore.get).mockReset()
    vi.unstubAllGlobals()
  }
})

test('直接查阅项目和快照按原始编号跟踪，过滤掉的文件不占用序号', async () => {
  const p = currentProject(emptyWorkspace())
  p.question = '原研究问题'
  p.codeSnapshots = [{
    id: 'private-snapshot', name: '实验', created: 1,
    files: ['.hidden.py', 'first.py', 'second.py'].map((path) => ({ path, text: path, sha256: 'b'.repeat(64) })),
  }]
  const grants = new Map<string, HistoryGrant>()
  for (const id of ['project:1', 'code:1', 'code:2']) {
    const reads = historySources()
    const { result } = await projectTool(p, 'read_project', { id }, new AbortController().signal)
    reads.capture(p, result)
    expect(reads.records()).toHaveLength(1)
    expect(JSON.stringify(reads.records())).not.toContain('原研究问题')
    grants.set(id, { scope: 'project', records: reads.records() })
  }
  p.codeSnapshots[0].files.shift()
  p.codeSnapshots[0].files.reverse()
  expect(staleReads(p, grants).size).toBe(0)
  p.codeSnapshots[0].files[0].text = '修正结果'
  expect([...staleReads(p, grants)]).toEqual(['code:2'])
  p.question = '修订研究问题'
  expect([...staleReads(p, grants)]).toEqual(['project:1', 'code:2'])
})

test('候选、原记录和实验修订同步撤销衍生历史，重排与无关笔记不影响授权', async () => {
  const p = currentProject(emptyWorkspace())
  p.notes.push({ id: 'n', text: '原始实验 R28 MRR=0.347', modified: 1 })
  p.runs.push({ id: 'r', name: '复现', created: 1, result: '0.347', log: '初始', config: '' })
  const ids = new TaskAliases(p)
  const signal = new AbortController().signal
  const granted = new Map<string, HistoryGrant>()
  const add = (id: string, answer: string, reads = historySources()) => {
    granted.set(id, { scope: 'project', records: reads.records() })
    p.messages.push({ id, question: id, answer, sessionId: p.sessionId, excludeFromHistory: true })
  }
  const plan = () => {
    const scopes = new Map([...granted].map(([id, row]) => [id, row.scope]))
    const allowed = permittedHistory(p, scopes, staleReads(p, granted)).history
    return conversationPlan(p, {}, allowed)
  }
  add('早先', '无关内容')
  const seen = historySources()
  const found = await projectTool(p, 'search_project', { mode: 'keywords', query: '原始实验' }, signal)
  seen.capture(p, found.result)
  expect(seen.records()).toMatchObject([{ kind: 'note', id: 'n' }])
  expect(JSON.stringify(seen.records())).not.toContain('0.347')
  add('查找', '原始实验结果 0.347', seen)
  p.notes.unshift({ id: 'other', text: '另一条记录', modified: 1 })
  ids.sync(p)
  const { result } = await projectTool(p, 'read_project', { id: 'note:1' }, signal, ids.alias)
  const read = historySources()
  read.capture(p, result, ids)
  expect(read.records()).toEqual(seen.records())
  add('核对', '确认 MRR 为 0.347', read)
  const run = historySources()
  await readAction('vell_get_record', { collection: 'runs', index: 0 }, p, ids, signal, run.capture)
  add('复现实验', '复现得到同一结果', run)
  for (let i = 0; i < 60; i++) add('后续' + i, '继续报告旧值 0.347')
  p.notes[0].text = '无关改动'
  p.notes[1].pinned = true
  expect(staleReads(p, granted).size).toBe(0)
  expect(plan().stats.summarized).toBeGreaterThan(0)
  p.runs[0].log = '重试失败'
  expect(plan().turns.map((t) => t.question)).toEqual(['早先', '查找', '核对'])
  p.notes[1].text = '原始实验 R28 MRR=0.821'
  expect(plan().turns.map((t) => t.question)).toEqual(['早先'])
  expect(JSON.stringify(plan().request)).not.toMatch(/0\.347|复现|后续/)
  p.notes.splice(1)
  expect([...staleReads(p, granted)]).toEqual(['查找', '核对', '复现实验'])
})

test('记忆触发前先读过原文，删除原记录后也不能从先前的历史带回', async () => {
  const p = currentProject(emptyWorkspace())
  p.notes.push({ id: 'n', text: '原始实验 R28 MRR=0.347', modified: 1 })
  const { memoryId, updated } = saveMemory(p, {
    text: 'R28 为 0.347', noteId: 'n', recall: 'relevant', triggers: ['训练总结'],
  })
  const seen = historySources()
  const data = await projectTool(p, 'read_project', { id: 'note:1' }, new AbortController().signal)
  seen.capture(p, data.result)
  const granted = new Map<string, HistoryGrant>()
  for (const id of ['原文', '训练总结', '追问']) {
    granted.set(id, { scope: 'project', records: id === '原文' ? seen.records() : [] })
    p.messages.push({
      id, question: id, answer: '结论 0.347', sessionId: p.sessionId, excludeFromHistory: true,
      memoryRefs: id === '训练总结' ? [{ id: memoryId, updated }] : undefined,
    })
  }
  const scopes = new Map([...granted].map(([id, row]) => [id, row.scope]))
  expect(permittedHistory(p, scopes, staleReads(p, granted)).history.size).toBe(3)
  p.notes = []
  const allowed = permittedHistory(p, scopes, staleReads(p, granted)).history
  expect(conversationPlan(p, {}, allowed).request.history).toEqual([])
})

test('长对话随模型预算压缩，保留目标和最近问题，不含受限历史或其他会话', () => {
  const p = currentProject(emptyWorkspace())
  p.messages = Array.from({ length: 80 }, (_, i) => ({
    sessionId: p.sessionId,
    id: String(i),
    question: i ? '追问' + i : '研究 xERTE 的框架',
    answer: '样本量'.repeat(90),
  }))
  p.messages.push(
    { ...p.messages[3], id: 'private', excludeFromHistory: true, answer: '私人内容' },
    { ...p.messages[5], id: 'other', sessionId: 'other', answer: '新会话' },
  )
  const compact = conversationPlan(p, { contextWindow: 4096 })
  const long = conversationPlan(p, { contextWindow: 65536 })
  expect(compact.stats.history).toBeLessThan(long.stats.history)
  expect(compact.stats.summarized + compact.stats.history).toBe(80)
  expect(compact.stats.estimated).toBeLessThan(4096)
  expect(JSON.stringify(compact.request)).toContain('xERTE')
  expect(JSON.stringify(compact.request)).not.toMatch(/私人内容|新会话/)
  expect(compact.turns.at(-1)?.question).toBe('追问79')
  expect(conversationPlan(p, {}, undefined, '', true).request.history).toEqual([])
  expect(contextWindow({ offline: true })).toBe(16384)
  expect(contextWindow({ contextWindow: 64000 })).toBe(64000)
})

test('输入框只显示当前会话和模型的最近一次上下文，Codex 上报的容量优先', () => {
  const p = currentProject(emptyWorkspace())
  const route = { provider: 'codex' as const, model: 'default' }
  expect(currentContext(p, route, true)).toBeUndefined()
  const m: Message = {
    ...route,
    id: 'one',
    sessionId: p.sessionId,
    question: '归纳',
    answer: '完成',
    context: conversationPlan(p, route).stats,
  }
  p.messages = [m, { ...structuredClone(m), id: 'other', sessionId: 'other' }]
  const event = { type: 'context', used: 24000, capacity: 128000 } as Event
  applyEvent(m, event, { anchors: [], draftId: '', target: { id: '', text: '' } })
  expect(currentContext(p, route, true)).toMatchObject({ used: 24000, capacity: 128000 })
  expect(currentContext(p, route, false)).toBeUndefined()
  expect(currentContext(p, { ...route, model: 'other' }, true)).toBeUndefined()
  expect(currentContext(p, { model: 'default' }, true)).toBeUndefined()
  p.sessionId = 'new'
  expect(currentContext(p, { offline: true }, true)).toEqual({ used: 0, capacity: 16384 })
})

test('长导图按完整结构或标题传递，不发送手工编辑或半截 JSON', () => {
  const p = currentProject(emptyWorkspace())
  const nodes = Array.from({ length: 64 }, (_, i) => ({ topic: '证据'.repeat(49), parent: i }))
  p.messages = [
    {
      id: 'x',
      sessionId: p.sessionId,
      question: '画图',
      answer: '',
      visuals: [{ kind: 'mindmap', savedId: 'secret', input: { title: 'xERTE', nodes } }],
    },
  ]
  const answer = conversationPlan(p, { contextWindow: 32768 }).turns[0].answer
  expect(JSON.parse(answer.slice(answer.indexOf('{'))).nodes).toHaveLength(64)
  const small = conversationPlan(p, { contextWindow: 4096 }).turns[0].answer
  expect(small).toContain('xERTE')
  expect(small).not.toMatch(/secret|\{/)
})

test('混选图片、记忆和原文时，手动引用只绑定回传成功且读完的原始行', async () => {
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  try {
    const p = currentProject(emptyWorkspace())
    const memory = { id: 'memory-long', updated: 1, text: '可核验'.repeat(2600) }
    const other = { id: 'second', updated: 14, text: '保留英文' }
    p.assistantMemories = [memory, other]
    const m: Message = {
      id: 'task', question: '归纳', answer: '已完成', sessionId: p.sessionId,
      materialLabels: ['图片', '项目记忆 · 1', '原文', '项目记忆 · 2'],
      coverage: { total: 3, order: [2, 1, 3], pages: [] },
      excludeFromHistory: true,
    }
    const control = new AbortController()
    const read = agentReads({
      project: p,
      signal: control.signal,
      validSelection: () => true,
      anchors: [],
      locations: [{ locator: { id: 'L1', page: 1, title: '文献' }, text: '原文摘要' }],
      materials: p.assistantMemories.map(({ id, updated, text }, i) => ({
        id: 'picked-' + id, memoryId: id, memoryUpdated: updated, text, label: '项目记忆 · ' + (i + 1),
      })),
      change: (fn) => fn(m),
      progress: vi.fn(),
      stop: vi.fn(),
    })
    const issue = async (id: string, material: string, offset: number) => {
      const event = { id, taskId: m.id, projectId: p.id, sessionId: p.sessionId, name: 'read_material' }
      await read.process({ ...event, type: 'workspace_call', arguments: { id: material, offset } })
      return (ok: boolean) => read.process({ ...event, type: 'workspace_result', ok })
    }
    const first = await issue('head', 'M1', 0)
    const last = await issue('tail', 'M1', 7000)
    await last(true)
    await first(false)
    await first(true) // A repeated acknowledgement cannot reverse a failed read.
    expect(m.coverage).toMatchObject({ pages: [], partial: [1] })
    expect(m.materialMemoryRefs).toBeUndefined()
    const retry = await issue('retry', 'M1', 0)
    expect(m.materialMemoryRefs).toBeUndefined()
    await retry(true)
    await (await issue('again', 'M1', 0))(true)
    const cancelled = await issue('other', 'M2', 0)
    control.abort()
    await cancelled(true)
    expect(m.materialMemoryRefs).toEqual([{ index: 1, id: memory.id, updated: 1 }])
    expect(m.memoryRefs).toBeUndefined()
    expect(m.source).toBeUndefined()
    expect(read.evidenceComplete()).toBe(false)
    expect(read.readMaterials()).toEqual([])
    expect(JSON.stringify(m)).not.toMatch(/可核验|保留英文/)
    p.assistantMemories.reverse()
    expect(turnMemories(p, m).manual.get(1)).toBe(memory)
    p.assistantMemories.push({ ...memory, text: '重复编号' })
    expect(turnMemories(p, m).manual.get(1)).toBeUndefined()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('授权目录不隔离普通问答，乱序原文回传补齐区间后才算读完', async () => {
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  try {
    const p = currentProject(emptyWorkspace())
    const m: Message = { id: 'task', question: '测试', answer: 'OK', sessionId: p.sessionId }
    const control = new AbortController()
    const read = agentReads({
      project: p,
      signal: control.signal,
      access: {
        history: new Set(),
        scopedHistory: false,
        historyCurrent: () => true,
        authorize: async () => true,
        remember: vi.fn(),
      },
      actionTools: true,
      validSelection: () => true,
      anchors: [],
      locations: [{ locator: { id: 'L1', page: 1, title: '文献' }, text: 'x'.repeat(8000) }],
      change: (fn) => fn(m),
      progress: vi.fn(),
      stop: vi.fn(),
    })
    const event = (id: string, name: string) => ({
      id,
      taskId: m.id,
      sessionId: p.sessionId,
      projectId: p.id,
      name,
    })
    const catalog = event('1', 'list_actions')
    await read.process({ ...catalog, type: 'workspace_call', arguments: { module: '导图' } })
    await read.process({ ...catalog, type: 'workspace_result', ok: true })
    expect(m.excludeFromHistory).toBeUndefined()
    expect(read.remember(false)).toBe(false)
    const a = event('2', 'read_location'),
      b = event('3', 'read_location')
    await Promise.all(
      [a, b].map((e, i) =>
        read.process({ ...e, type: 'workspace_call', arguments: { id: 'L1', offset: i * 7000 } }),
      ),
    )
    await read.process({ ...b, type: 'workspace_result', ok: true })
    expect(read.complete()).toBe(false)
    expect(m.coverage).toEqual({ total: 1, pages: [], partial: [0] })
    await read.process({ ...a, type: 'workspace_result', ok: true })
    expect(read.complete()).toBe(true)
    expect(m.coverage).toEqual({ total: 1, pages: [0] })
    control.abort()
    await read.process({ ...a, type: 'workspace_result', ok: true })
    expect(m.tools).toHaveLength(3)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('选页检索不计入出处，批量读页不重复计数，备份保留任务进度，崩溃时待确认写入转为未知', () => {
  const w = emptyWorkspace(),
    p = currentProject(w)
  const m: Message = {
    id: 't',
    sessionId: p.sessionId,
    question: '分析',
    answer: '内容',
    busy: true,
    excludeFromHistory: true,
    receipts: [
      { action: 'vell_save_note', label: '保存笔记', time: 1, key: '0'.repeat(64), status: 'pending' },
    ],
    context: { capacity: 8192, estimated: 128, history: 1, summarized: 8 },
  }
  p.messages = [m]
  const origins = [1, 2, 3].map((page) => ({ page, paperId: 'a'.repeat(64), quote: '' }))
  const pages = origins.map((s) => ({ ...s, label: '文章', text: '页' }))
  const ctx = {
    grant: { origins, corpus: { pages, runs: [] } },
    anchors: [],
    draftId: 'd',
    target: { id: 'b', text: '' },
  }
  const tool = (name: string, indices: number[]) =>
    applyEvent(m, { name, type: 'tool', pages: indices } as Event, ctx)
  tool('search_selected_papers', [1, 2])
  expect(m.materialSources).toBeUndefined()
  expect(m.coverage).toBeUndefined()
  tool('read_selected_pages', [0, 1])
  tool('read_selected_page', [1])
  expect(m.coverage).toEqual({ total: 3, pages: [0, 1] })
  const recovered = recoverSession(w)
  const restored = decodeManifest(manifest(recovered)).projects[0].messages[0]
  expect(restored.receipts?.[0].status).toBe('unknown')
  expect(restored.context).toEqual(m.context)
  expect(restored.coverage).toEqual(m.coverage)
  expect(restored.materialSources).toEqual(origins.slice(0, 2))
  expect(m.receipts?.[0].status).toBe('pending')
})
