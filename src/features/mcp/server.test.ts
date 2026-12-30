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
  expect(tools).toHaveLength(97)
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
  expect(tools).toHaveLength(118)
  const run = await call('save_run', { projectId: p.id, name: '对照', log: '实验日志' })
  expect(run.result.isError).not.toBe(true)
  expect(JSON.stringify(await call('list_messages', { projectId: p.id }))).toContain('未授权回答')
  const created = (await call('create_project', { name: '新的课题' })).result.structuredContent
  expect((await call('get_project', { projectId: created.projectId })).result.structuredContent.name).toBe(
    '新的课题',
  )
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
  expect((await call('search_history', { projectId: hidden.id, query: 'xerte' })).result.isError).toBe(true)
  close()
  expect((await call('task_progress', { projectId: p.id })).error?.code).toBe(-32000)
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
