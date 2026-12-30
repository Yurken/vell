import { expect, test, vi } from 'vitest'
import { currentProject, emptyWorkspace, type Message } from '../../shared/model'
import { conversationPlan, contextWindow, currentContext } from './conversation'
import { decodeManifest, manifest } from '../backup/shared'
import { agentReads } from './agentReads'
import { applyEvent, type Event } from './taskEvents'
import { recoverSession } from '../workspace/projectRecovery'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))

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

test('授权目录不隔离普通问答，乱序原文回传补齐区间后才算读完', async () => {
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  try {
    const p = currentProject(emptyWorkspace())
    const m: Message = { id: 'task', question: '测试', answer: 'OK', sessionId: p.sessionId }
    const control = new AbortController()
    const read = agentReads({
      project: p,
      signal: control.signal,
      access: { history: new Set(), authorize: async () => true, remember: vi.fn() },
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

test('选页检索只记出处，批量读页不重复计数，备份保留任务进度，崩溃时待确认写入转为未知', () => {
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
  tool('search_selected_papers', [1])
  expect(m.coverage).toBeUndefined()
  tool('read_selected_pages', [0, 1])
  tool('read_selected_page', [1])
  expect(m.coverage).toEqual({ total: 3, pages: [0, 1] })
  const recovered = recoverSession(w)
  const restored = decodeManifest(manifest(recovered)).projects[0].messages[0]
  expect(restored.receipts?.[0].status).toBe('unknown')
  expect(restored.context).toEqual(m.context)
  expect(restored.coverage).toEqual(m.coverage)
  expect(m.receipts?.[0].status).toBe('pending')
})
