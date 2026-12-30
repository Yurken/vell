import { expect, test, vi } from 'vitest'
import { emptyWorkspace, currentProject } from '../../shared/model'
import type { Args } from '../mcp/access'
import { createServer } from '../mcp/server'
import { createPaper } from '../workspace/shared'
import { checkedId } from '../workspace/original'
import { WorkspaceStore } from '../workspace/store'
import { actionSession, listActions } from './execute'

const { bytes, getPage } = vi.hoisted(() => ({
  bytes: new TextEncoder().encode('%PDF-1.4\nstartxref\n%%EOF'),
  getPage: vi.fn(async (page: number) => ({
    getTextContent: async () => ({ items: [{ str: '文件证据' + page, hasEOL: false }] }),
    cleanup() {},
  })),
}))
vi.mock('../workspace/storage', () => ({ database: { readPdf: async () => bytes } }))
vi.mock('../reader/pdfDocument', () => ({
  openPdfDocument: () => ({
    promise: Promise.resolve({ numPages: 9, getPage }),
    destroy: async () => {},
  }),
}))

async function fixture(approved = true, write = true) {
  const w = emptyWorkspace()
  const p = currentProject(w)
  const paperId = await checkedId(bytes, bytes.length)
  p.papers.push({ ...createPaper(paperId, '私有文件.pdf', bytes.length), page: 7 })
  p.messages.push({ id: 'task', sessionId: p.sessionId, question: '翻译', answer: '', busy: true })
  const store = new WorkspaceStore({
    load: async () => ({ data: JSON.stringify(w), revision: 1 }),
    save: async (rev) => rev + 1,
    readPdf: async () => bytes,
    storePdf: async () => {},
  })
  await store.init()
  const live = () => currentProject(store.get().data!)
  store.editProject(p.id, (project) => {
    project.messages[0].busy = true
  })
  const controller = new AbortController()
  const session = actionSession(store, live(), 'task', controller.signal, async () => approved)
  const agent = async (name: string, args: Args = {}) =>
    (await session.execute({ name: 'vell_' + name, args })).result
  const handle = createServer(
    store,
    { write, privateRecords: false, projectId: p.id },
    () => !controller.signal.aborted,
  )
  const mcp = async (name: string, args: Args = {}) =>
    (await handle({
      jsonrpc: '2.0',
      id: 42,
      method: 'tools/call',
      params: { name: 'vell_' + name, arguments: { projectId: p.id, paperId, ...args } },
    })) as unknown as { result: { structuredContent: Args; isError?: boolean }; error?: unknown }
  getPage.mockClear()
  return { agent, mcp, live, paperId, controller }
}

const translation = { task: '翻译', start: 7, count: 1, language: '中文', text: '第七页译文' }

test('MCP 只定位文件，调用方自主读取并保存，拒绝跨项目、越界、只读写入及已撤销共享', async () => {
  const { mcp, live, paperId, controller } = await fixture()
  const scope = (await mcp('prepare_study', { task: '翻译' })).result.structuredContent
  expect(scope).toMatchObject({
    status: 'ready',
    paperId,
    start: 7,
    count: 1,
    language: '中文',
    read: 'vell_read_pdf',
    save: 'vell_add_study',
  })
  expect(getPage).not.toHaveBeenCalled()
  expect(JSON.stringify(scope)).not.toContain('文件证据')
  expect((await mcp('read_pdf', { page: 7 })).result.structuredContent).toMatchObject({
    pages: [{ page: 7, text: '文件证据7' }],
  })
  const saved = (await mcp('add_study', translation)).result.structuredContent
  expect(saved).toMatchObject({ paperId, studyId: expect.any(String) })
  expect(live().papers[0].studies?.[0]).toMatchObject({ ...translation, id: saved.studyId })
  expect((await mcp('prepare_study', { projectId: 'other' })).result.isError).toBe(true)
  expect((await mcp('add_study', { ...translation, start: 10 })).result.isError).toBe(true)
  controller.abort()
  expect((await mcp('prepare_study')).error).toBeDefined()
  const restricted = await fixture(true, false)
  expect((await restricted.mcp('add_study', translation)).error).toBeDefined()
  expect(restricted.live().papers[0].studies).toBeUndefined()
})

test('Vell 可发现研读，按文件别名查阅，确认后写入并拿到引用，撤销、越权或拒绝时不写入', async () => {
  const { agent, live, paperId, controller } = await fixture()
  expect(JSON.stringify(listActions({ query: '研读' }))).toContain('vell_prepare_study')
  const alias = 'paper:1'
  const scope = await agent('prepare_study', { paperId: alias, task: '翻译' })
  expect(scope).toMatchObject({ status: 'ready', paperId: alias, start: 7, count: 1, read: 'read_paper' })
  expect(getPage).not.toHaveBeenCalled()
  expect(JSON.stringify(scope)).not.toContain(paperId)
  for (const id of [paperId, 'paper:2', 'note:1'])
    await expect(agent('prepare_study', { paperId: id })).rejects.toThrow()
  expect(await agent('read_pdf', { paperId: alias, page: 7 })).toMatchObject({
    pages: [{ page: 7, text: '文件证据7' }],
  })
  const save = { paperId: alias, ...translation }
  expect(await agent('add_study', save)).toMatchObject({
    status: 'saved',
    paperId: alias,
    studyId: 'study:1',
  })
  expect(live().papers[0].studies?.[0]).toMatchObject(translation)
  controller.abort()
  await expect(agent('prepare_study', { paperId: alias })).rejects.toThrow()
  const denied = await fixture(false)
  expect(await denied.agent('add_study', save)).toMatchObject({ status: 'cancelled' })
  expect(denied.live().papers[0].studies).toBeUndefined()
})
