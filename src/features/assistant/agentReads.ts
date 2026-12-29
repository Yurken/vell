import { invoke } from '@tauri-apps/api/core'
import type { Message, Project, Source } from '../../shared/model'
import { readLocation, type PaperLocation } from './paperLocations'
import { projectTool } from './projectTools'
import type { ProjectAccess } from './useAgentWorkspace'
import { sourceScope } from './shared'

type Read = {
  id: string
  name: string
  projectId: string
  sessionId: string
  taskId: string
}
export type ReadEvent = Read &
  ({ type: 'workspace_call'; arguments: Record<string, unknown> } | { type: 'workspace_result'; ok: boolean })

const actions: Record<string, string> = {
  list_actions: '查看 Vell 操作',
  run_action: '执行 Vell 操作',
  list_project: '浏览项目资料',
  search_project: '检索项目资料',
  read_project: '读取项目记录',
  search_paper: '检索文献',
  read_paper: '读取文献',
  read_location: '读取原文',
  list_files: '浏览文件夹',
  search_files: '检索文件夹',
  read_file: '读取文件',
  read_pdf_file: '读取文件夹中的 PDF',
}

type PendingRead = {
  id: string
  name: string
  label: string
  sources?: Source[]
  start: number
  outcome?: 'cancelled' | 'interactive' | 'skipped'
  action?: string
  publicOnly?: boolean
  location?: { id: string; offset: number; text: string }
}

type Options = {
  actionTools?: boolean
  signal: AbortSignal
  project: Project
  access?: ProjectAccess
  locations: PaperLocation[]
  anchors: (Source | undefined)[]
  matrix?: boolean
  change: (write: (message: Message) => void) => void
  progress: (action: string) => void
  stop: () => Promise<void>
}

// Use the send-time snapshot until an approved edit commits. Action sessions
// preserve the original aliases across edits within this task.
export function agentReads(options: Options) {
  const { project, signal, access, locations, change, progress } = options
  const pending = new Map<string, PendingRead>()
  let allowed: Promise<boolean> | undefined
  let used = false
  let session: ReturnType<typeof import('../actions/execute').actionSession> | undefined
  let privateRead = false
  const visited = new Map<string, [number, number][]>()
  function covered(id: string, size: number) {
    let end = 0
    for (const [a, b] of (visited.get(id) ?? []).sort((x, y) => x[0] - y[0])) {
      if (a > end) break
      end = Math.max(b, end)
    }
    return end === size
  }

  async function authorize() {
    allowed ??= access?.authorize(signal) ?? Promise.resolve(false)
    return allowed
  }

  async function process(e: ReadEvent) {
    if (signal.aborted || !Object.hasOwn(actions, e.name)) return
    if (e.type === 'workspace_result') {
      const entry = pending.get(e.id)
      if (!entry || entry.name !== e.name) return
      const { label, sources, location, publicOnly } = entry
      if (e.ok && location) {
        const intervals = visited.get(location.id) ?? []
        intervals.push([location.offset, location.offset + location.text.length])
        visited.set(location.id, intervals)
      }
      pending.delete(e.id)
      progress(pending.values().next().value?.label ?? '')
      used ||= e.ok && !publicOnly
      change((m) => {
        ;(m.toolDetails ??= []).push({
          index: m.tools?.length ?? 0,
          name: entry.action ?? entry.name,
          ms: Math.round(performance.now() - entry.start),
          status: !e.ok ? 'failed' : (entry.outcome ?? 'complete'),
        })
        ;(m.tools ??= []).push(
          e.ok ? label : actions[e.name] + (e.name === 'run_action' ? ' · 未完成' : ' · 未读取'),
        )
        if (location && e.ok)
          m.coverage = {
            total: locations.length,
            pages: locations.flatMap((loc, i) => (covered(loc.locator.id, loc.text.length) ? [i] : [])),
          }
        if (!e.ok || publicOnly) return
        m.excludeFromHistory = true
        if (sources?.length && !options.matrix) {
          // A project search may also have consulted non-PDF evidence.
          const anchors = access || locations.length > 1 ? [undefined] : options.anchors
          const previous = m.source ? [m.source] : (m.materialSources ?? [])
          Object.assign(m, sourceScope([...anchors, ...previous, ...sources]))
        }
      })
      return
    }
    if (pending.has(e.id) || pending.size >= 3) return
    const { id, name, taskId, arguments: args } = e
    const current: PendingRead = { start: performance.now(), id, name, label: actions[name] }
    pending.set(id, current)
    progress(current.label)
    let result: unknown = null
    let ok = false
    try {
      if (name === 'list_actions') {
        if (!access || !options.actionTools) throw Error('本轮未授权操作项目。')
        const { listActions } = await import('../actions/execute')
        result = listActions(args)
        current.publicOnly = true
      } else if (name === 'read_location') {
        const read = readLocation(locations, args)
        current.location = read.result
        result = read.result
        current.label = read.label
        current.sources = read.sources
      } else {
        if (!access) throw Error('此任务未开放项目查阅。')
        if (!(await authorize())) throw Error('用户未授权查阅项目，请停止调用项目工具。')
        if (signal.aborted) return
        if (name === 'run_action') {
          if (!options.actionTools) throw Error('本轮未授权操作项目。')
          if (!session) {
            const { actionSession } = await import('../actions/execute')
            const { workspaceStore } = await import('../workspace/useWorkspace')
            session = actionSession(workspaceStore, project, taskId, signal)
          }
          const response = await session.execute(args)
          current.label = response.label
          current.sources = response.sources
          result = response.result
          current.action = String(args.name)
          const status = (result as { status?: string } | null)?.status
          if (status === 'cancelled' || status === 'interactive') current.outcome = status
          if (status === 'already_saved') current.outcome = 'skipped'
          current.publicOnly = args.name === 'vell_find_actions' || status === 'cancelled'
          if (response.privateRead) privateRead = true
        } else if (name === 'read_pdf_file') {
          if (!access.folder) throw Error('没有关联的项目文件夹。')
          const { readFolderPdf } = await import('./agentPdf')
          result = await readFolderPdf(taskId, id, args, signal)
          current.label = '读取文献 · ' + String(args.path).slice(0, 240) + ' · 第 ' + args.page + ' 页'
        } else if (name === 'list_files' || name === 'search_files' || name === 'read_file') {
          if (!access.folder) throw Error('没有关联的项目文件夹。')
          if (typeof args.path === 'string' && args.path) current.label += ' · ' + args.path.slice(0, 240)
        } else {
          const read = await (session ? session.read(name, args) : projectTool(project, name, args, signal))
          result = read.result
          current.label = read.label
          current.sources = read.sources
        }
      }
      ok = true
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      result = /^[\u4e00-\u9fff][^\r\n]{0,100}$/u.test(reason)
        ? reason
        : name === 'run_action'
          ? '操作未完成，请检查参数或缩小范围。'
          : '读取失败，请检查位置或缩小范围。'
    }
    if (signal.aborted || document.documentElement.dataset.vellLocked || !pending.has(id)) return
    try {
      await invoke('assistant_workspace_reply', { taskId, id, ok, result })
    } catch {
      if (!signal.aborted) await options.stop()
    }
  }
  return {
    process,
    authorize,
    isolate: () => {
      privateRead = true
    },
    remember: (inherited: boolean) => !privateRead && (inherited || used),
    complete: () =>
      locations.length > 0 && locations.every((loc) => covered(loc.locator.id, loc.text.length)),
  }
}
