import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { useEffect, useSyncExternalStore } from 'react'
import type { WorkspaceStore } from '../workspace/store'
import type { Access, Args } from './access'
import { installingUpdate } from '../preferences/appUpdates'

export type RemoteTool = { name: string; description?: string; inputSchema: Args }
export type Remote = { id: string; name: string; tools: RemoteTool[]; allowed: string[]; local: boolean }
export type ToolRequest = {
  type: 'mcp_approval'
  server: string
  tool: string
  id: string
  arguments: Args
  taskId: string
  projectId: string
  sessionId: string
}
export type Config = {
  transport: 'stdio' | 'http'
  name: string
  url?: string
  token?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
}
type Host = { url: string; token: string; session: string; access: Access }
type Ticket = { session: string; id: string; message: unknown }
type State = { host?: Host; remotes: Remote[]; request?: ToolRequest }
let data: State = { remotes: [] }
let generation = 0
let boot: Promise<unknown> | undefined
const listeners = new Set<() => void>()
function publish(changes: Partial<State>) {
  data = { ...data, ...changes }
  for (const cb of listeners) cb()
}
function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}
export const useMcp = () => useSyncExternalStore(subscribe, () => data)
export const availableTools = (offline: boolean) =>
  data.remotes.some((r) => r.allowed.length && (!offline || r.local))
const visible = () => document.documentElement.dataset.vellLocked !== 'true'

export async function share(store: WorkspaceStore, access: Access, port: number) {
  const start = generation
  await boot
  const { createServer } = await import('./server')
  if (start !== generation || !visible()) return
  const requests = new Channel<Ticket>()
  const result = await invoke<Host>('mcp_listen', { requests, port })
  if (start !== generation || !visible()) {
    await invoke('mcp_stop', { session: result.session })
    return
  }
  const current = () => data.host?.session === result.session && generation === start && visible()
  const handler = createServer(store, access, () => current() && !installingUpdate())
  let queue = Promise.resolve()
  requests.onmessage = ({ session, id, message }) => {
    const expires = Date.now() + 90000
    queue = queue
      .then(async () => {
        if (!current() || session !== result.session) return
        const response =
          Date.now() < expires
            ? await handler(message)
            : {
                jsonrpc: '2.0',
                id: (message as Args)?.id ?? null,
                error: { code: -32000, message: '请求超时' },
              }
        if (current()) await invoke('mcp_reply', { session, id, response })
      })
      .catch(() => {}) // A caller can disconnect before the reply.
  }
  publish({ host: { ...result, access } })
}
export async function stopSharing() {
  const session = data.host?.session
  if (!session) return
  publish({ host: undefined })
  await invoke('mcp_stop', { session })
}
export async function connect(config: Config) {
  const start = generation
  await boot
  if (start !== generation || !visible()) return
  const remote = await invoke<Remote>('mcp_connect', { config })
  if (start !== generation || !visible()) {
    await invoke('mcp_disconnect', { id: remote.id })
    return
  }
  const local =
    config.transport === 'stdio' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(config.url!).hostname)
  publish({ remotes: [...data.remotes, { ...remote, local, allowed: [] }] })
}
export async function authorize(id: string, tools: string[]) {
  await invoke('mcp_allow', { id, tools })
  publish({ remotes: data.remotes.map((r) => (r.id === id ? { ...r, allowed: tools } : r)) })
}
export async function disconnect(id: string) {
  await invoke('mcp_disconnect', { id })
  publish({ remotes: data.remotes.filter((r) => r.id !== id) })
}
export function manualCall(id: string, name: string, args: Args) {
  if (!visible() || !data.remotes.some((r) => r.id === id && r.allowed.includes(name)))
    throw Error('请先选择要使用的工具')
  return invoke('mcp_call', { id, name, arguments: args })
}
export function requestTool(request: ToolRequest) {
  if (!visible() || data.request) {
    void invoke('mcp_approve', { id: request.id, allow: false }).catch(() => {})
    return
  }
  publish({ request })
}
export function finishTool(taskId: string) {
  if (data.request?.taskId === taskId) publish({ request: undefined })
}
export function approve(id: string, allow: boolean) {
  if (data.request?.id !== id) return
  publish({ request: undefined })
  return invoke('mcp_approve', { id, allow: allow && visible() }).catch(() => {})
}

// Access belongs to the unlocked desktop session. Never serialize credentials or grants in a project.
function reset() {
  generation++
  publish({ host: undefined, remotes: [], request: undefined })
  boot = Promise.allSettled([invoke('mcp_stop', { session: null }), invoke('mcp_disconnect', { id: null })])
}
export function useMcpLifecycle() {
  useEffect(() => {
    if (!isTauri()) return
    reset()
    window.addEventListener('vell-cover', reset)
    window.addEventListener('pagehide', reset)
    return () => {
      window.removeEventListener('vell-cover', reset)
      window.removeEventListener('pagehide', reset)
      reset()
    }
  }, [])
}
