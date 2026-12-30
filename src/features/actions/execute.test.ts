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
