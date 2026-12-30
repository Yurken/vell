// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { currentProject, emptyWorkspace } from '../../shared/model'
import { actionSession, listActions } from '../actions/execute'
import { snapshot as approval, subscribe } from '../actions/approval'
import { createServer } from '../mcp/server'
import type { Args } from '../mcp/access'
import { maxChatBytes } from '../assistant/useImagePaste'
import { WorkspaceStore } from '../workspace/store'
import {
  ownPanel,
  panelState,
  registerImageTarget,
  registerThreads,
  attach,
  detach,
  switchPanel,
  type ChatPort,
} from './session'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }))
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn()
  vi.mocked(invoke).mockReset()
  vi.unstubAllGlobals()
})

async function setup() {
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: vi.fn() })
  const store = new WorkspaceStore({
    load: async () => ({ data: JSON.stringify(emptyWorkspace()), revision: 1 }),
    save: async (revision) => revision + 1,
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  const p = currentProject(store.get().data!)
  const show = vi.fn()
  cleanup.push(ownPanel(p.id, show))
  await switchPanel(p.id, 'vell')
  show.mockClear()
  const selected = 'score = 0.93\npassword=private-data\n/Users/private/demo.py'
  const port: ChatPort = {
    project: p.id,
    binding: 'never-export-the-grant',
    selection: () => selected,
    result: () => '完成实验，score = 0.93',
    stop: vi.fn(async () => detach(port)),
  }
  let active = true
  function external(write = true, privateRecords = true) {
    const host = createServer(store, { projectId: p.id, write, privateRecords }, () => active)
    async function rpc(method: string, params: Args = {}) {
      return (await host({ jsonrpc: '2.0', id: 1, method, params })) as unknown as {
        result: { tools: { name: string }[]; structuredContent: Args; isError?: boolean }
        error?: { code: number }
      }
    }
    return {
      rpc,
      call: (action: string, args: Args = {}) =>
        rpc('tools/call', { name: 'vell_codex', arguments: { projectId: p.id, action, ...args } }),
    }
  }
  const assistant = () => {
    store.editProject(p.id, (d) =>
      d.messages.push({ id: 'task', sessionId: p.sessionId, busy: true, question: '编码', answer: '' }),
    )
    const controller = new AbortController()
    const session = actionSession(store, p, 'task', controller.signal)
    return (action: string, args: Args = {}) =>
      session.execute({ name: 'vell_codex', args: { action, ...args } })
  }
  return {
    external,
    assistant,
    port,
    store,
    p,
    show,
    revoke: () => {
      active = false
    },
  }
}

test('MCP 和助手只能请求用户粘贴到当前草稿，确认仅回传数量，禁止读取或注入图片', async () => {
  const { p, external, assistant, store } = await setup()
  const { call, rpc } = external()
  expect(JSON.stringify((await rpc('tools/list')).result.tools)).toContain('pasteImage')
  expect(JSON.stringify(listActions({ query: '粘贴图片' }))).toContain('vell_codex')
  expect((await external(false).call('pasteImage')).error?.code).toBe(-32602)
  expect((await external(true, false).call('pasteImage')).error?.code).toBe(-32602)
  expect((await call('pasteImage', { projectId: 'other' })).result.isError).toBe(true)
  expect((await call('pasteImage', { images: ['https://example.invalid'] })).result.isError).toBe(true)
  expect((await call('pasteImage')).result.structuredContent.status).toBe('interactive')
  const append = vi.fn()
  const images = Array.from({ length: 6 }, (_, i) => ({
    label: '粘贴图片 ' + (i + 1),
    id: 'private' + i,
    image: 'data:image/png;base64,AQ==',
    imageTokens: 64,
  }))
  let allow = false
  let changed = false
  const release = registerImageTarget({ project: p.id, mode: 'vell', reserved: [], append })
  cleanup.push(
    release,
    subscribe(() => {
      const item = approval()
      if (!item) return
      expect(item.reservedImages).toEqual([])
      if (changed) release()
      item.respond(allow ? { images } : false)
    }),
  )
  expect((await call('pasteImage')).result.structuredContent.status).toBe('cancelled')
  expect(append).not.toHaveBeenCalled()
  allow = true
  expect((await call('pasteImage')).result.structuredContent).toEqual({
    status: 'completed',
    mode: 'vell',
    added: 6,
    sent: false,
  })
  expect(append).toHaveBeenCalledWith(images)
  changed = true
  expect((await call('pasteImage')).result.isError).toBe(true)
  expect(append).toHaveBeenCalledTimes(1)
  changed = false
  await switchPanel(p.id, 'codex')
  cleanup.push(registerImageTarget({ project: p.id, mode: 'codex', reserved: [], append }))
  const run = assistant()
  await expect(run('pasteImage', { projectId: 'other' })).rejects.toThrow()
  await expect(run('pasteImage', { images })).rejects.toThrow()
  expect((await run('pasteImage')).result).toEqual({
    status: 'completed',
    mode: 'codex',
    added: 6,
    sent: false,
  })
  allow = false
  expect((await run('pasteImage')).result.status).toBe('cancelled')
  await expect(run('pasteImage')).rejects.toThrow(/取消/)
  expect(append).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(store.get().data)).not.toContain('data:image/')
  expect(invoke).not.toHaveBeenCalled()
})

test('MCP 和内置助手按已有草稿的剩余额度校验，达到上限后不再追加', async () => {
  const { p, external, assistant } = await setup()
  const append = vi.fn()
  const { call } = external()
  const images = [{ id: 'new', label: '粘贴图片 2', image: 'data:image/png;base64,AQI=', imageTokens: 64 }]
  const reserve = (left: number) =>
    cleanup.push(
      registerImageTarget({
        project: p.id,
        mode: 'vell',
        reserved: [{ label: '粘贴图片 1', bytes: maxChatBytes - left }],
        append,
      }),
    )
  cleanup.push(subscribe(() => approval()?.respond({ images })))
  reserve(1)
  expect((await call('pasteImage')).result.isError).toBe(true)
  reserve(0)
  expect((await call('pasteImage')).result.structuredContent.status).toBe('interactive')
  expect(append).not.toHaveBeenCalled()
  reserve(2)
  expect((await call('pasteImage')).result.structuredContent.status).toBe('completed')
  const run = assistant()
  reserve(1)
  await expect(run('pasteImage')).rejects.toThrow('16 MiB')
  reserve(0)
  expect((await run('pasteImage')).result.status).toBe('interactive')
  reserve(2)
  expect((await run('pasteImage')).result.status).toBe('completed')
  expect(append).toHaveBeenCalledTimes(2)
})

test('MCP 和助手仅能在确认后准备当前项目工作目录，返回来源而不暴露路径或授权', async () => {
  const { external, assistant, p } = await setup()
  let allow = false
  cleanup.push(subscribe(() => approval()?.respond(allow)))
  const { call } = external()
  expect((await external(false).call('workspace')).error?.code).toBe(-32602)
  expect((await call('workspace', { projectId: 'other' })).result.isError).toBe(true)
  expect((await call('workspace', { path: '/tmp' })).result.isError).toBe(true)
  expect((await call('workspace')).result.structuredContent.status).toBe('cancelled')
  expect(invoke).not.toHaveBeenCalled()
  allow = true
  vi.mocked(invoke).mockResolvedValueOnce({ automatic: true, binding: 'secret', name: 'private' })
  expect((await call('workspace')).result.structuredContent).toEqual({
    status: 'completed',
    source: 'project',
  })
  expect(invoke).toHaveBeenCalledWith('experiment_directory', { projectId: p.id, prepareProject: true })
  const run = assistant()
  await expect(run('workspace', { projectId: 'other' })).rejects.toThrow()
  vi.mocked(invoke).mockResolvedValueOnce({ automatic: false, binding: 'secret', name: 'private' })
  expect((await run('workspace')).result).toEqual({ status: 'completed', source: 'linked' })
  allow = false
  expect((await run('workspace')).result.status).toBe('cancelled')
  await expect(run('workspace')).rejects.toThrow(/取消/)
  expect(invoke).toHaveBeenCalledTimes(2)
})

test('MCP 需读写和私密资料授权，禁止直接注入命令，仅分享获准的对话内容', async () => {
  const { external, p, show, port, store } = await setup()
  for (const limited of [external(false), external(true, false)]) {
    expect((await limited.rpc('tools/list')).result.tools.some((t) => t.name === 'vell_codex')).toBe(false)
    expect((await limited.call('status')).error?.code).toBe(-32602)
  }
  const { call, rpc } = external()
  expect((await rpc('tools/list')).result.tools.some((t) => t.name === 'vell_codex')).toBe(true)
  expect((await call('open', { projectId: 'other' })).result.isError).toBe(true)
  expect((await call('open', { command: 'echo' })).result.isError).toBe(true)
  expect((await call('open', { prompt: 'x\u001b[201~' })).result.isError).toBe(true)
  let approve = false
  cleanup.push(subscribe(() => approval()?.respond(approve)))
  expect((await call('open')).result.structuredContent.status).toBe('cancelled')
  expect(show).not.toHaveBeenCalled()
  approve = true
  expect((await call('open', { prompt: '运行测试' })).result.structuredContent.status).toBe('interactive')
  expect(panelState(p.id).draft?.prompt).toBe('运行测试')
  expect(panelState(p.id).port).toBeUndefined()
  expect((await call('selection')).result.structuredContent.status).toBe('interactive')
  attach(port)
  const state = (await call('status')).result.structuredContent
  expect(state).toMatchObject({ mode: 'codex', sessionOpen: true, draftPending: true })
  expect(JSON.stringify(state)).not.toMatch(/grant|运行测试|score/)
  const result = (await call('selection')).result.structuredContent
  expect((await call('result')).result.structuredContent.text).toContain('完成实验')
  expect(result.text).toContain('score = 0.93')
  expect(result.text).not.toMatch(/private-data|Users/)
  approve = false
  expect((await call('stop')).result.structuredContent.status).toBe('cancelled')
  expect(port.stop).not.toHaveBeenCalled()
  approve = true
  expect((await call('stop')).result.structuredContent.sessionOpen).toBe(false)
  expect(port.stop).toHaveBeenCalledOnce()
  expect((await call('useVell')).result.structuredContent.mode).toBe('vell')
  expect(JSON.stringify(store.get().data)).not.toMatch(/never-export|运行测试|0\.93/)
})

test('Vell 助手可交接草稿、读取选中结果并继续登记实验，越权和取消不会触发切换', async () => {
  const { assistant, p, port, store } = await setup()
  expect(JSON.stringify(listActions({ module: '编程' }))).toContain('vell_codex')
  const run = assistant()
  await expect(run('open', { projectId: 'other' })).rejects.toThrow()
  await expect(run('write', { text: 'test' })).rejects.toThrow()
  cleanup.push(
    subscribe(() => {
      const a = approval()
      a?.respond(a.title !== '结束 Codex 会话')
    }),
  )
  expect((await run('open', { prompt: '运行实验' })).result.status).toBe('interactive')
  expect(panelState(p.id).draft?.origin).toBe('Vell 助手')
  attach(port)
  const selected = await run('selection')
  expect(selected.privateRead).toBe(true)
  expect((await run('result')).result.text).toContain('完成实验')
  expect(selected.result.text).toContain('score')
  const save = actionSession(store, p, 'task', new AbortController().signal)
  expect(
    (
      await save.execute({
        name: 'vell_save_run',
        args: { name: '对比实验', status: '已记录', result: selected.result.text },
      })
    ).result.status,
  ).toBe('saved')
  expect(currentProject(store.get().data!).runs[0].result).toContain('0.93')
  expect((await run('stop')).result.status).toBe('cancelled')
  await expect(run('stop')).rejects.toThrow(/取消/)
  await expect(run('useVell')).rejects.toThrow(/取消/)
  expect((await run('status')).result.sessionOpen).toBe(true)
  expect(port.stop).not.toHaveBeenCalled()
  window.dispatchEvent(new Event('vell-cover'))
  expect(port.stop).toHaveBeenCalledOnce()
  expect(panelState(p.id).draft).toBeUndefined()
})

test('授权在确认期间撤销，或切换项目时，阻止响应和对话残留', async () => {
  const { external, p, show, port, revoke } = await setup()
  cleanup.push(
    subscribe(() => {
      revoke()
      approval()?.respond(true)
    }),
  )
  expect((await external().call('open')).error?.code).toBe(-32000)
  expect(show).not.toHaveBeenCalled()
  await switchPanel(p.id, 'codex')
  attach(port)
  cleanup.shift()!()
  expect(port.stop).toHaveBeenCalledOnce()
  expect(() => panelState(p.id)).toThrow()
})

test('MCP 和助手只能恢复及归档已显示的会话，取消或切换目录后禁止继续', async () => {
  const { p, external, assistant } = await setup()
  const { call } = external()
  await switchPanel(p.id, 'codex')
  const open = vi.fn(async () => true)
  const archive = vi.fn(async () => true)
  const library = {
    project: p.id,
    threads: [{ id: 'first', title: '对比实验 /Users/private/demo', updated: 1 }],
    open,
    archive,
  }
  const revoke = registerThreads(library)
  cleanup.push(revoke)
  let approve = true
  cleanup.push(subscribe(() => approval()?.respond(approve)))
  expect(JSON.stringify((await call('history')).result.structuredContent)).not.toContain('private')
  expect((await call('resume', { thread: 'other' })).result.isError).toBe(true)
  approve = false
  expect((await call('archive', { thread: 'first' })).result.structuredContent.status).toBe('cancelled')
  expect(archive).not.toHaveBeenCalled()
  approve = true
  expect((await call('archive', { thread: 'first' })).result.structuredContent.status).toBe('completed')
  expect(archive).toHaveBeenCalledOnce()
  const run = assistant()
  expect((await run('history')).result.threads).toMatchObject([{ thread: 'first' }])
  await expect(run('archive', { thread: 'other' })).rejects.toThrow()
  expect((await run('resume', { thread: 'first' })).result.status).toBe('completed')
  expect(open).toHaveBeenCalledOnce()
  revoke()
  expect((await run('history')).result.status).toBe('interactive')
})
