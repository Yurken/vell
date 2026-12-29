import { expect, test, vi } from 'vitest'
import { emptyWorkspace, currentProject } from '../../shared/model'
import type { Args } from '../mcp/access'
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
  const start = () => {
    store.editProject(initial.id, (x) =>
      x.messages.push({ id: 'task', sessionId: x.sessionId, question: '工作', answer: '', busy: true }),
    )
    const session = actionSession(store, initial, 'task', controller.signal, ask)
    const run = (name: string, args: Args = {}) => session.execute({ name: 'vell_' + name, args })
    return { run, session }
  }
  return { start, initial, store, controller, live }
}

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
  expect(ask).toHaveBeenCalledTimes(2)
  const cancelled = await fixture(async () => false)
  expect((await cancelled.start().run('search_history', { query: 'xERTE' })).result).toMatchObject({
    status: 'cancelled',
  })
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
