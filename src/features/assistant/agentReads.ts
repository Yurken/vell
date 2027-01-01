import { invoke } from '@tauri-apps/api/core'
import type { Message, Project, Source } from '../../shared/model'
import { locationReader, type PaperLocation } from './paperLocations'
import { projectTool } from './projectTools'
import type { ProjectAccess } from './useAgentWorkspace'
import { sourceScope } from './shared'
import { materialSlots, readMaterial } from './taskMaterials'
import type { Material } from './materialScope'
import { studyFile } from './studyFile'
import { isMemoryWrite } from './memories'
import { historySources } from './historySources'
import { validMaterialMemoryRefs } from './materialMemoryRefs'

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
  read_material: '查阅资料',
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
  location?: { id: string; offset: number; length: number; size: number }
}

type Options = {
  actionTools?: boolean
  signal: AbortSignal
  project: Project
  currentProject?: () => Project
  access?: ProjectAccess
  locations: PaperLocation[]
  materials?: Material[]
  validSelection?: () => boolean
  study?: Message['study']
  canReadFile?: () => boolean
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
  const materials = options.materials ?? []
  const readLocation = locationReader(project, locations, signal)
  const target = options.study
  const index = project.papers.findIndex((item) => item.id === target?.paperId)
  const file =
    target && index >= 0
      ? studyFile(project.papers[index], 'paper:' + (index + 1), target, signal)
      : undefined
  const slots = materialSlots(materials)
  const ids = target
    ? Array.from({ length: target.count }, (_, i) => String(target.start + i))
    : [...locations.map((loc) => loc.locator.id), ...slots.map(({ id }) => id)]
  const preferences = new Set(slots.filter(({ item }) => item.memoryId).map(({ id }) => id))
  const evidence = ids.filter((id) => !preferences.has(id))
  let allowed: Promise<boolean> | undefined
  let used = false
  let session: ReturnType<typeof import('../actions/execute').actionSession> | undefined
  let privateRead = false
  const history = historySources(options.currentProject)
  const visited = new Map<string, [number, number][]>()
  const complete = new Set<string>()
  function covered(intervals: [number, number][], size: number) {
    let end = 0
    for (const [a, b] of intervals.sort((x, y) => x[0] - y[0])) {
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
      if (e.ok && location && !complete.has(location.id)) {
        const intervals = visited.get(location.id) ?? []
        intervals.push([location.offset, location.offset + location.length])
        if (covered(intervals, location.size)) {
          complete.add(location.id)
          visited.delete(location.id)
        } else visited.set(location.id, intervals)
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
        if (location && e.ok) {
          const partial = ids.flatMap((id, i) => (visited.has(id) ? [i] : []))
          m.coverage = {
            total: ids.length,
            pages: ids.flatMap((id, i) => (complete.has(id) ? [i] : [])),
            ...(partial.length ? { partial } : {}),
            ...(m.coverage?.order ? { order: m.coverage.order } : {}),
          }
        }
        if (!e.ok || publicOnly) return
        m.excludeFromHistory = true
        // L slots precede M slots, but the picker can interleave PDF excerpts,
        // images and notes. Attach only acknowledged reads to the original row.
        const order = m.coverage?.order
        if (order && location && preferences.has(location.id) && complete.has(location.id)) {
          const refs = slots.flatMap(({ id, item }, i) =>
            item.memoryId && item.memoryUpdated !== undefined && complete.has(id)
              ? [{ index: order[locations.length + i], id: item.memoryId, updated: item.memoryUpdated }]
              : [],
          )
          if (refs.length && validMaterialMemoryRefs({
            materialLabels: m.materialLabels,
            coverage: m.coverage,
            excludeFromHistory: m.excludeFromHistory,
            materialMemoryRefs: refs,
          }))
            m.materialMemoryRefs = refs
        }
        if (sources?.length && !options.matrix) {
          // A project search may also have consulted non-PDF evidence.
          const anchors = access || evidence.length > 1 ? [undefined] : options.anchors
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
      if (target) {
        if (!file || !options.canReadFile?.()) throw Error('文献已移除或研读授权已失效。')
        const read = await file(name, args)
        if (!options.canReadFile()) throw Error('文献已移除或研读授权已失效。')
        current.location = read.coverage
        current.label = read.label
        current.sources = read.sources
        result = read.result
      } else if (name === 'list_actions') {
        if (!access || !options.actionTools) throw Error('本轮未授权操作项目。')
        const { listActions } = await import('../actions/execute')
        result = listActions(args)
        current.publicOnly = true
      } else if (name === 'read_material') {
        if (!options.validSelection?.()) throw Error('材料或授权已变化。')
        const read = readMaterial(materials, args)
        current.location = read.coverage
        current.label = read.label
        result = read.result
      } else if (name === 'read_location') {
        if (!options.validSelection?.()) throw Error('选区或授权已变化。')
        const read = await readLocation(args)
        if (!options.validSelection()) throw Error('选区或授权已变化。')
        const { id, offset, text } = read.result
        current.location = {
          id,
          offset,
          length: text.length,
          size: locations.find((loc) => loc.locator.id === id)!.text.length,
        }
        result = read.result
        current.label = read.label
        current.sources = read.sources
      } else {
        if (!access) throw Error('此任务未开放项目查阅。')
        if (!(await authorize())) throw Error('用户未授权查阅项目，请停止调用项目工具。')
        if (signal.aborted) return
        if (name === 'run_action' && !options.actionTools) throw Error('本轮未授权操作项目。')
        const needsSession =
          name === 'run_action' ||
          (name === 'read_project' && options.actionTools) ||
          name === 'search_project'
        if (needsSession && !session) {
          const { actionSession } = await import('../actions/execute')
          const { workspaceStore } = await import('../workspace/useWorkspace')
          session = actionSession(workspaceStore, project, taskId, signal, undefined, history.capture)
        }
        if (name === 'run_action' && session) {
          // A request to save or forget a preference may spell out the
          // preference itself, including when the user declines the write.
          if (isMemoryWrite(args.name)) {
            privateRead = true
            change((m) => {
              m.excludeFromHistory = true
            })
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
          const active = session
          const read = await (active ? active.read(name, args) : projectTool(project, name, args, signal))
          if (!active) history.capture(project, read.result)
          result = read.result
          current.label = read.label
          current.sources = read.sources
          if (
            name === 'search_project' &&
            (result as { status?: string }).status === 'cancelled'
          ) {
            current.outcome = 'cancelled'
            current.publicOnly = true
          }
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
    historyRecords: history.records,
    readMaterials: () =>
      slots.flatMap(({ id, item }) => (complete.has(id) && !item.memoryId ? [item] : [])),
    evidenceComplete: () => evidence.length > 0 && evidence.every((id) => complete.has(id)),
    complete: () => ids.length > 0 && ids.every((id) => complete.has(id)),
  }
}
