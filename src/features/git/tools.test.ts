// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { currentProject, emptyWorkspace } from '../../shared/model'
import { actionSession, listActions } from '../actions/execute'
import { snapshot as approval, subscribe } from '../actions/approval'
import { createServer } from '../mcp/server'
import type { Args } from '../mcp/access'
import { WorkspaceStore } from '../workspace/store'
import { clearRepository, snapshot, type Repository, type Request } from './repository'
import { gitTools } from './tools'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }))
afterEach(() => {
  clearRepository()
  invoke.mockReset()
})

async function setup() {
  const w = emptyWorkspace()
  const store = new WorkspaceStore({
    load: async () => ({ data: JSON.stringify(w), revision: 1 }),
    save: async (revision) => revision + 1,
    storePdf: async () => {},
    readPdf: async () => new Uint8Array(),
  })
  await store.init()
  const p = currentProject(store.get().data!)
  const rev = 'b'.repeat(64)
  const next = 'c'.repeat(64)
  const directory = { binding: 'local-binding', name: 'sandbox' }
  const change = { original: null, index: '.', worktree: 'M', conflict: false, submodule: false }
  const repo: Repository = {
    initialized: true,
    empty: false,
    branch: 'main',
    head: 'a'.repeat(40),
    upstream: 'origin/main',
    ahead: 2,
    behind: 0,
    revision: rev,
    operation: null,
    branches: ['main', 'feature'],
    remote: {
      name: 'origin',
      branch: 'main',
      fetchUrl: 'https://example.com/fetch',
      pushUrl: 'https://example.com/push',
    },
    history: [{ hash: 'a'.repeat(40), time: 1, author: 'private author', subject: 'password=do-not-send' }],
    changes: [
      { ...change, path: 'src/model.py' },
      { ...change, path: '.env' },
    ],
  }
  const calls: Request[] = []
  invoke.mockImplementation(async (command: string, args) => {
    if (command === 'experiment_directory') return directory
    if (command !== 'git_repository' || args.projectId !== p.id || args.binding !== directory.binding)
      throw Error('scope')
    calls.push(args.request)
    if (args.request.action === 'status') return { repository: repo }
    if (args.revision !== rev) throw Error('stale')
    if (args.request.action === 'diff')
      return {
        patch:
          'diff --git a/src/model.py b/src/model.py\n+rank(8)\n+password=do-not-send\n+/Users/me/file.txt',
      }
    if (args.request.action === 'show') return { patch: 'diff --git a/.env b/.env\n+data' }
    if (args.request.action === 'stage')
      return {
        repository: {
          ...repo,
          revision: next,
          changes: [{ ...change, path: 'src/model.py', index: 'M', worktree: '.' }],
        },
      }
    throw Error('unexpected action')
  })
  function server(write = true, privateRecords = true) {
    let active = true
    const handle = createServer(store, { projectId: p.id, write, privateRecords }, () => active)
    async function rpc(method: string, params: Args = {}) {
      return (await handle({ jsonrpc: '2.0', id: 7, method, params })) as unknown as {
        result: { tools: { name: string }[]; structuredContent: Args; isError?: boolean }
        error?: { code: number }
      }
    }
    const call = (name: string, args: Args = {}) =>
      rpc('tools/call', {
        name: 'vell_git_' + name,
        arguments: { projectId: p.id, ...args },
      })
    return {
      rpc,
      call,
      close: () => {
        active = false
      },
    }
  }
  function assistant() {
    store.editProject(p.id, (draft) =>
      draft.messages.push({ id: 't', sessionId: p.sessionId, question: '查看改动', busy: true, answer: '' }),
    )
    const controller = new AbortController()
    const session = actionSession(store, p, 't', controller.signal)
    const run = (name: string, args: Args = {}) => session.execute({ name: 'vell_git_' + name, args })
    return { run, controller, session }
  }
  return { rev, next, calls, assistant, server, store }
}

test('MCP 只在读写与私密资料均授权时发现 Git 操作，逐次确认并返回实际版本', async () => {
  const { server, calls, rev, next, store } = await setup()
  for (const limited of [server(false), server(true, false)]) {
    expect((await limited.rpc('tools/list')).result.tools.some((t) => t.name.startsWith('vell_git_'))).toBe(
      false,
    )
    expect((await limited.call('status')).error?.code).toBe(-32602)
  }
  const { rpc, call, close } = server()
  const tools = (await rpc('tools/list')).result.tools.filter((t) => t.name.startsWith('vell_git_'))
  expect(tools.map((t) => t.name)).toEqual(gitTools.map((t) => t.name))
  expect((await call('status', { projectId: 'other' })).result.isError).toBe(true)
  expect((await call('status', { path: '/tmp/outside' })).result.isError).toBe(true)
  expect(invoke).not.toHaveBeenCalled()
  let accept = false
  const stop = subscribe(() => approval()?.respond(accept))
  try {
    expect((await call('status')).result.structuredContent.status).toBe('cancelled')
    expect(calls).toEqual([])
    accept = true
    const status = (await call('status')).result.structuredContent
    expect(status).toMatchObject({ status: 'completed', branch: 'main', revision: rev, total: 2 })
    expect(JSON.stringify(status)).not.toMatch(
      /sandbox|local-binding|private author|example.com|do-not-send|\.env/,
    )
    const project = currentProject(store.get().data!)
    const saved = await rpc('tools/call', {
      name: 'vell_save_run',
      arguments: { projectId: project.id, name: '对比实验', revision: status.head },
    })
    expect(saved.result.structuredContent).toMatchObject({ status: '计划中' })
    expect(currentProject(store.get().data!).runs[0].revision).toBe('a'.repeat(40))
    for (const path of ['../file.py', '.env', '/tmp/data.txt']) {
      expect((await call('diff', { revision: rev, path, staged: false })).result.isError).toBe(true)
    }
    const patch = (await call('diff', { revision: rev, path: 'src/model.py', staged: false })).result
      .structuredContent
    expect(patch.text).toContain('rank(8)')
    expect(patch.text).not.toMatch(/do-not-send|Users/)
    expect((await call('show', { revision: rev, hash: 'a'.repeat(40) })).result.isError).toBe(true)
    const staged = await call('stage', { revision: rev, path: 'src/model.py' })
    expect(staged.result.structuredContent).toMatchObject({ status: 'completed', revision: next, staged: 1 })
    expect((await call('stage', { revision: rev, path: 'src/model.py' })).result.isError).toBe(true)
    expect(calls.map((c) => c.action)).toEqual(['status', 'diff', 'show', 'stage'])
    expect(JSON.stringify(store.get().data)).not.toMatch(/local-binding|src\/model|do-not-send/)
    close()
    expect((await call('status')).error?.code).toBe(-32000)
  } finally {
    stop()
  }
})

test('Vell 助手按本轮操作列表继续暂存，拒绝换项目和额外参数，取消推送不会执行或重复请求', async () => {
  const { assistant, rev, next, calls, store } = await setup()
  expect(JSON.stringify(listActions({ module: '仓库' }))).toContain('vell_git_stage')
  const { run, session } = assistant()
  await expect(run('status', { projectId: 'other' })).rejects.toThrow()
  await expect(run('push', { revision: rev, force: true })).rejects.toThrow()
  let target = ''
  const stop = subscribe(() => {
    const review = approval()
    if (review?.title === '推送当前分支') target = JSON.stringify(review.fields)
    review?.respond(review.title !== '推送当前分支')
  })
  try {
    const state = await run('status')
    expect(state.privateRead).toBe(true)
    expect(state.result.revision).toBe(rev)
    expect(JSON.stringify(state)).not.toMatch(/do-not-send|local-binding|\.env/)
    const saved = await session.execute({
      name: 'vell_save_run',
      args: { name: '对比实验', revision: state.result.head },
    })
    expect(saved.result.status).toBe('saved')
    expect(currentProject(store.get().data!).runs[0].revision).toBe('a'.repeat(40))
    const result = await run('stage', { revision: rev, path: 'src/model.py' })
    expect(result.result).toMatchObject({ revision: next, staged: 1 })
    expect((await run('push', { revision: next })).result.status).toBe('cancelled')
    expect(target).toContain('https://example.com/push')
    await expect(run('push', { revision: next })).rejects.toThrow(/取消/)
    expect(calls).toEqual([{ action: 'status' }, { action: 'stage', path: 'src/model.py' }])
    window.dispatchEvent(new Event('vell-cover'))
    expect(snapshot('local-binding')).toBeUndefined()
    await expect(run('commit', { revision: next, message: 'x' })).rejects.toThrow(/授权/)
  } finally {
    stop()
  }
})

test('确认期间撤销共享或取消任务会阻止 Git 调用，未关联时明确等待用户操作', async () => {
  const { server, assistant, calls } = await setup()
  const mcp = server()
  const stop = subscribe(() => {
    if (approval()) mcp.close()
    approval()?.respond(true)
  })
  try {
    expect((await mcp.call('status')).error?.code).toBe(-32000)
    const { run, controller } = assistant()
    invoke.mockResolvedValueOnce(null)
    expect((await run('status')).result.status).toBe('interactive')
    controller.abort()
    await expect(run('status')).rejects.toThrow()
    expect(calls).toEqual([])
  } finally {
    stop()
  }
})
