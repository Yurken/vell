import {
  emptyWorkspace,
  type Workspace,
  type Project,
  type EditWorkspace,
  type EditProject,
} from '../../shared/model'
import { baseForEdit } from './edits'
import { DraftHistory } from '../writing/history'
import { updateDraftTimes } from '../research/timeline'
import { refreshReviews } from '../submission/reviewState'
import type { Database } from './storage'

type Status = 'loading' | 'ready' | 'saving' | 'error' | 'conflict'
type Snapshot = { data: Workspace | null; status: Status; error?: string }

export function parseWorkspace(raw: string | null): Workspace {
  if (raw === null) return emptyWorkspace()
  const data = JSON.parse(raw) as Workspace
  if (
    data?.schema !== 1 ||
    !Array.isArray(data.projects) ||
    !data.projects.some((p) => p.id === data.active)
  ) {
    throw new Error('无法识别此工作区，原始数据已保留')
  }
  for (const p of data.projects) {
    if (
      !p.drafts.some((d) => d.id === p.draftId) ||
      !Array.isArray(p.papers) ||
      !Array.isArray(p.notes) ||
      !Array.isArray(p.tabs) ||
      !Array.isArray(p.messages) ||
      !Array.isArray(p.submissions) ||
      !Array.isArray(p.runs)
    ) {
      throw new Error('项目数据不完整，原始数据已保留')
    }
    for (const m of p.messages)
      if (m.busy) {
        m.busy = false
        m.error = '任务已中断，已保留部分结果'
      }
  }
  return data
}

export class WorkspaceStore {
  readonly draftHistory = new DraftHistory()
  private version = 0
  private pending = false
  private writing: Promise<boolean> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private state: Snapshot = { data: null, status: 'loading' }
  private subscribers = new Set<() => void>()
  constructor(private db: Database) {}
  get = () => this.state
  subscribe = (callback: () => void) => {
    this.subscribers.add(callback)
    return () => {
      this.subscribers.delete(callback)
    }
  }
  private publish(snapshot: Snapshot) {
    this.state = snapshot
    this.subscribers.forEach((fn) => fn())
  }
  async init() {
    try {
      const { data, revision } = await this.db.load()
      const workspace = parseWorkspace(data)
      this.draftHistory.clear()
      this.version = revision
      this.publish({ data: workspace, status: 'ready' })
    } catch {
      this.publish({
        data: null,
        status: 'error',
        error: '工作区读取失败。已保留原始数据，请检查存储权限并重新打开。',
      })
    }
  }
  edit: EditWorkspace = (change) => {
    if (!this.state.data) return
    const data = structuredClone(this.state.data)
    change(data)
    for (const p of data.projects) {
      const before = this.state.data.projects.find((prev) => prev.id === p.id)
      if (before) this.trackChanges(before, p)
    }
    this.draftHistory.prune(data.projects)
    this.markPending(data)
  }
  private trackChanges(previous: Project, next: Project) {
    if (
      previous.drafts === next.drafts &&
      previous.runs === next.runs &&
      previous.submissions === next.submissions
    )
      return
    refreshReviews(previous, next)
    updateDraftTimes(previous, next, (old, d) => this.draftHistory.track(previous, next, old, d))
  }
  // Typing and reader scrolling never need to copy unrelated projects.
  editProject = (id: string, change: Parameters<EditProject>[0]) => {
    const previous = this.state.data
    if (!previous) return
    const index = previous.projects.findIndex((p) => p.id === id)
    if (index === -1) return
    const projects = previous.projects.slice()
    const next = baseForEdit(projects[index], change)
    change(next)
    this.trackChanges(projects[index], next)
    projects[index] = next
    this.markPending({ ...previous, projects })
  }
  private markPending(data: Workspace) {
    this.pending = true
    if (this.state.status === 'conflict' || this.state.status === 'error') {
      this.publish({ ...this.state, data })
      return
    }
    this.publish({ data, status: 'saving' })
    // An active flush drains new edits itself. A second timer could retry a failed write.
    if (!this.writing && this.pending) this.timer ??= setTimeout(() => void this.flush(), 250)
  }
  private async drain() {
    while (this.pending && this.state.data) {
      this.pending = false
      try {
        this.version = await this.db.save(this.version, JSON.stringify(this.state.data))
      } catch (reason) {
        this.pending = true
        const conflict = String(reason).includes('workspace_conflict')
        this.publish({
          data: this.state.data,
          status: conflict ? 'conflict' : 'error',
          error: conflict
            ? '另一窗口已修改工作区。请先导出当前草稿，再重新打开。'
            : '无法保存。请检查可用空间和写入权限。',
        })
        return false
      }
    }
    this.publish({ data: this.state.data, status: 'ready' })
    return true
  }
  flush = async (): Promise<boolean> => {
    if (!this.state.data || this.state.status === 'conflict') return false
    // A concurrent caller may already have taken the next edit and cleared pending.
    while (this.pending || this.writing) {
      clearTimeout(this.timer)
      this.timer = undefined
      this.writing ??= this.drain().finally(() => {
        this.writing = null
      })
      if (!(await this.writing)) return false
    }
    return true
  }
  async appendCopies(
    base: Workspace,
    copies: Workspace['projects'],
    active: string,
    commit: Database['save'],
  ) {
    if (this.state.status !== 'ready' || this.dirty() || this.state.data !== base)
      throw new Error('预览后工作区已变化，请重新选择文件。')
    const ids = new Set([...base.projects, ...copies].map((p) => p.id))
    if (ids.size !== base.projects.length + copies.length || !copies.some((p) => p.id === active))
      throw new Error('项目副本标识冲突，请重新选择文件。')
    const append = (w: Workspace) => ({ ...w, active, projects: [...w.projects, ...copies] })
    let failure: unknown
    this.writing = Promise.resolve()
      .then(async () => {
        try {
          this.version = await commit(this.version, JSON.stringify(append(base)))
          // Keep changes made to existing projects while the PDF transaction was in flight.
          this.state = { data: append(this.state.data!), status: 'saving' }
        } catch (e) {
          failure = e || new Error('恢复失败。')
        }
        return this.drain()
      })
      .finally(() => {
        this.writing = null
      })
    this.publish({ data: base, status: 'saving' })
    await this.flush()
    if (failure) throw failure
  }
  dirty = () => this.pending || Boolean(this.writing)
}
