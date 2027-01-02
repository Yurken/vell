import { afterEach, expect, test, vi } from 'vitest'
import { createProject, currentProject, emptyWorkspace } from '../../shared/model'
import type { Args } from '../mcp/access'
import { createServer } from '../mcp/server'
import { checkedId } from '../workspace/original'
import { createPaper } from '../workspace/shared'
import { WorkspaceStore } from '../workspace/store'
import { snapshot, subscribe, type Ask } from './approval'
import { actionSession, listActions } from './execute'

const { bytes, claim, premise, repeated } = vi.hoisted(() => ({
  bytes: new TextEncoder().encode('%PDF-1.4\nstartxref\n%%EOF'),
  claim: '任意两个范数等价。',
  premise: '以下所有空间均为有限维。',
  repeated: '实向量空间',
}))
vi.mock('../workspace/storage', () => ({ database: { readPdf: async () => bytes } }))
vi.mock('../reader/pdfDocument', () => ({
  openPdfDocument: () => ({
    promise: Promise.resolve({
      numPages: 4,
      getPage: async (page: number) => ({
        getTextContent: async () => ({
          items: [{ str: [premise, repeated + '。' + repeated, '', claim][page - 1], hasEOL: false }],
        }),
        cleanup() {},
      }),
    }),
    destroy: async () => {},
  }),
}))
afterEach(() => vi.unstubAllGlobals())

async function fixture(write = true) {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const hidden = createProject('隐藏项目')
  w.projects.push(hidden)
  const paperId = await checkedId(bytes, bytes.length)
  p.papers.push(createPaper(paperId, '泛函分析.pdf', bytes.length))
  const noteId = 'private-note-id'
  p.notes.push({ id: noteId, text: '范数等价', modified: 1, source: { paperId, page: 4, quote: claim } })
  const store = new WorkspaceStore({
    load: async () => ({ data: JSON.stringify(w), revision: 1 }),
    save: async (rev) => rev + 1,
    readPdf: async () => bytes,
    storePdf: async () => {},
  })
  await store.init()
  const live = () => currentProject(store.get().data!)
  const controller = new AbortController()
  const handle = createServer(
    store,
    { write, privateRecords: false, projectId: p.id },
    () => !controller.signal.aborted,
  )
  const mcp = async (name: string, args: Args) => {
    const response = (await handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'vell_' + name,
        arguments: name === 'find_actions' ? args : { projectId: p.id, ...args },
      },
    })) as unknown as { result?: { structuredContent: Args; isError?: boolean }; error?: unknown }
    if (response.result?.isError || response.error) throw Error(JSON.stringify(response))
    return response.result?.structuredContent
  }
  function agent(ask: Ask) {
    store.editProject(p.id, (q) => {
      q.messages.push({
        id: 'task',
        sessionId: q.sessionId,
        question: '核对定理的前提',
        answer: '',
        busy: true,
      })
    })
    const session = actionSession(store, live(), 'task', controller.signal, ask)
    return async (name: string, args: Args) => (await session.execute({ name: 'vell_' + name, args })).result
  }
  return { live, store, controller, mcp, agent, paperId, noteId, hidden }
}

const add = (noteId: string, paperId: string) => ({
  noteId,
  action: 'add',
  source: { paperId, page: 1, quote: premise },
  scope: '仅限第二节',
})
const open = (noteId: string, paperId: string) => ({
  noteId,
  paperId,
  view: 'pdf',
  page: 1,
  premiseNumber: 1,
})

test('MCP 核实前提原文、版次和授权，取消或确认中发生变更时不写入，能按页回查和导出', async () => {
  const { mcp, live, paperId, noteId, store, hidden, controller } = await fixture()
  const input = add(noteId, paperId)
  const denied = await fixture(false)
  await expect(denied.mcp('set_note_premise', input)).rejects.toThrow()
  await expect(denied.mcp('open', open(noteId, paperId))).rejects.toThrow()
  await expect(mcp('export_note', { noteId, projectId: hidden.id })).rejects.toThrow()
  expect(JSON.stringify(await mcp('find_actions', { query: '前提' }))).toContain('vell_set_note_premise')
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', { documentElement: { dataset: {} } })
  let decision: 'cancel' | 'save' | 'change' = 'cancel'
  const reviews: string[] = []
  const stop = subscribe(() => {
    const request = snapshot()
    if (!request) return
    reviews.push(JSON.stringify(request.fields))
    if (decision === 'change')
      store.editProject(live().id, (p) => {
        p.notes[0].text = '更新过的主张'
      })
    request.respond(decision !== 'cancel')
  })
  try {
    for (const bad of [
      { projectId: hidden.id },
      { noteId: 'other' },
      { source: { ...input.source, page: 5 } },
      { source: { ...input.source, quote: '猜测的前提' } },
      { source: { paperId, page: 2, quote: repeated } },
      { source: { ...input.source, start: 1, end: 4 } },
      { source: { ...input.source, start: 0, end: premise.length + 1 } },
      { source: live().notes[0].source },
    ])
      await expect(mcp('set_note_premise', { ...input, ...bad })).rejects.toThrow()
    expect(reviews).toHaveLength(0)
    expect(await mcp('set_note_premise', input)).toEqual({ status: 'cancelled' })
    expect(reviews[0]).toContain(claim)
    expect(reviews[0]).toContain(premise)
    decision = 'change'
    await expect(mcp('set_note_premise', input)).rejects.toThrow(/变化/)
    expect(live().notes[0].premises).toBeUndefined()
    decision = 'save'
    const result = await mcp('set_note_premise', input)
    expect(result).toMatchObject({ status: 'saved', noteId, paperId, premiseNumber: 1, page: 1 })
    expect(live().notes[0].premises?.[0].source).toEqual({ ...input.source, start: 0, end: premise.length })
    expect(await mcp('get_record', { collection: 'notes', id: noteId })).toMatchObject({
      record: { premises: [{ source: input.source, scope: input.scope }] },
    })
    expect(await mcp('export_note', { noteId })).toMatchObject({
      text: expect.stringMatching(/第 4 页[^]*第 1 页[^]*有限维/),
    })
    await expect(mcp('open', { ...open(noteId, paperId), page: 4 })).rejects.toThrow()
    await expect(mcp('open', { view: 'pdf', paperId, premiseNumber: 1 })).rejects.toThrow()
    decision = 'cancel'
    expect(await mcp('open', open(noteId, paperId))).toEqual({ status: 'cancelled' })
    expect(live().focus).toBeUndefined()
    decision = 'save'
    expect(await mcp('open', open(noteId, paperId))).toMatchObject({ status: 'opened', premiseNumber: 1 })
    expect(live().focus).toEqual(live().notes[0].premises?.[0].source)
    const remove = { noteId, premiseNumber: 1, action: 'remove' }
    await expect(mcp('set_note_premise', { ...remove, expectedModified: 1 })).rejects.toThrow()
    expect(await mcp('set_note_premise', { ...remove, expectedModified: result!.modified })).toMatchObject({
      status: 'saved',
      premiseCount: 0,
    })
    controller.abort()
    await expect(mcp('export_note', { noteId })).rejects.toThrow()
  } finally {
    stop()
  }
})

test('Vell 使用本轮编号确认并读取多处前提，连续修改、打开和引用，隐藏真实 ID', async () => {
  const { agent, paperId, noteId, live } = await fixture()
  const ask = vi.fn<Ask>(async () => true)
  const run = agent(ask)
  const input = add('note:1', 'paper:1')
  expect(JSON.stringify(listActions({ query: '定理' }))).toContain('vell_set_note_premise')
  for (const bad of [{ projectId: 'other' }, { noteId }, { source: { ...input.source, paperId } }])
    await expect(run('set_note_premise', { ...input, ...bad })).rejects.toThrow()
  expect(ask).not.toHaveBeenCalled()
  const result = await run('set_note_premise', input)
  expect(result).toMatchObject({ status: 'saved', paperId: 'paper:1', noteId: 'note:1', premiseNumber: 1 })
  expect(ask.mock.calls[0][0].fields).toContainEqual(['前提 · 第 1 页', premise])
  const updated = await run('set_note_premise', {
    action: 'edit',
    scope: '仅第二节的 V',
    noteId: result.noteId,
    premiseNumber: result.premiseNumber,
    expectedModified: result.modified,
  })
  expect(updated.status).toBe('saved')
  const list = await run('list_notes', {})
  expect(list.items[0]).toMatchObject({
    id: 'note:1',
    modified: updated.modified,
    source: { page: 4, paperId: 'paper:1' },
    premises: [{ premiseNumber: 1, source: input.source, scope: '仅第二节的 V' }],
  })
  const exported = await run('export_note', { noteId: result.noteId })
  expect(exported.text).toMatch(/范数等价[^]*第 4 页[^]*第 1 页[^]*有限维[^]*仅第二节的 V/)
  expect(await run('open', open(result.noteId, result.paperId))).toMatchObject({
    status: 'opened',
    view: 'pdf',
    paperId: 'paper:1',
    page: 1,
    premiseNumber: 1,
  })
  expect(live().focus?.quote).toBe(premise)
  expect(
    await run('save_paragraph', { draftId: 'draft:1', noteId: 'note:1', text: '在有限维下范数等价。' }),
  ).toMatchObject({ status: 'saved' })
  expect(live().drafts[0].blocks[0].extraSources).toEqual([live().notes[0].premises?.[0].source])
  const raw = JSON.stringify([result, list, exported])
  expect(raw).not.toContain(noteId)
  expect(raw).not.toContain(paperId)
})

test('Vell 取消后不重复申请，目标在审批中变化时拒绝写入', async () => {
  for (const mode of ['cancel', 'change']) {
    const { agent, store, live } = await fixture()
    const run = agent(async () => {
      if (mode === 'cancel') return false
      store.editProject(live().id, (p) => {
        p.notes[0].text = '更改主张'
      })
      return true
    })
    const input = add('note:1', 'paper:1')
    if (mode === 'cancel') expect(await run('set_note_premise', input)).toMatchObject({ status: 'cancelled' })
    await expect(run('set_note_premise', input)).rejects.toThrow(/取消|变化/)
    expect(live().notes[0].premises).toBeUndefined()
  }
})
