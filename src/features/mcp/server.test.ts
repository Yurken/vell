import { test, expect } from 'vitest'
import { createProject, emptyWorkspace, currentProject } from '../../shared/model'
import { WorkspaceStore } from '../workspace/store'
import type { Access, Args } from './access'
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
  expect(names).toHaveLength(28)
  expect(names).toContain('vell_list_notes')
  expect(names).not.toContain('vell_save_note')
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
  expect(tools).toHaveLength(62)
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
test('完整授权支持新项目及可选的对话读取；只读取已完成消息', async () => {
  const { call, p, send } = await fixture({ write: true, projectId: undefined, privateRecords: true })
  const tools = (await send('tools/list')).result.tools
  expect(new Set(tools.map((t) => t.name)).size).toBe(65)
  const run = await call('save_run', { projectId: p.id, name: '对照', log: '实验日志' })
  expect(run.result.isError).not.toBe(true)
  expect(JSON.stringify(await call('list_messages', { projectId: p.id }))).toContain('未授权回答')
  const created = (await call('create_project', { name: '新的课题' })).result.structuredContent
  expect((await call('get_project', { projectId: created.projectId })).result.structuredContent.name).toBe(
    '新的课题',
  )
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
