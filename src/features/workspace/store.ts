import { type Workspace, type Project, type EditWorkspace, type EditProject } from '../../shared/model'
import { baseForEdit } from './edits'
import { trackRecentChanges } from './recentItems'
import { DraftHistory } from '../writing/history'
import { updateDraftTimes } from '../research/timeline'
import { refreshReviews } from '../submission/reviewState'
import { reconcileProjects, recoverSession } from './projectRecovery'
import { workspaceDelta } from './projectDelta'
import type { Database } from './storage'
import type { ConflictPlan } from './conflict'
import { parseStoredWorkspace } from './parse'

type Status = 'loading' | 'ready' | 'saving' | 'error' | 'conflict'
type Snapshot = { data: Workspace | null; status: Status; error?: string }

export { parseWorkspace } from './parse'

export class WorkspaceStore {
  readonly draftHistory = new DraftHistory()
  private version = 0
  private incremental = false
  private lastSaved?: Workspace
  private resolving = false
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
      const { data, revision, incremental } = await this.db.load()
      this.incremental = !!incremental
      const saved = parseStoredWorkspace(data)
      const workspace = recoverSession(saved)
      this.draftHistory.clear()
      this.version = revision
      this.lastSaved = saved
      this.publish({ data: workspace, status: 'ready' })
    } catch {
      this.publish({
        data: null,
        status: 'error',
        error: '工作区读取失败。已保留原始数据，请检查存储权限并重新打开。',
      })
    }
  }
  // A search result changes only the active project. Preserve the previous
  // location and avoid cloning every project's drafts and experiment files.
  activateProject(from: string, target: string) {
    const data = this.state.data
    if (!data || data.active !== from || !data.projects.some((p) => p.id === target)) return false
    if (target !== from) this.markPending({ ...data, active: target })
    return true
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
      previous.drafts !== next.drafts ||
      previous.runs !== next.runs ||
      previous.submissions !== next.submissions
    ) {
      refreshReviews(previous, next)
      this.draftHistory.reconcileRuns(previous, next)
      updateDraftTimes(previous, next, (old, d) => this.draftHistory.track(previous, next, old, d))
    }
    trackRecentChanges(previous, next)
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
        const writing = this.state.data
        const delta =
          this.incremental && this.version > 0 && this.lastSaved && this.db.saveDelta
            ? workspaceDelta(this.lastSaved, writing)
            : undefined
        if (delta && this.db.saveDelta) {
          if (delta.updates.length || delta.active) {
            const revision = await this.db.saveDelta(this.version, delta)
            if (revision !== this.version + 1) {
              // Another instance saved an unrelated project. Never advance
              // the global CAS baseline on a stale in-memory copy.
              const record = await this.db.load()
              if (record.revision !== revision || !record.data) throw Error('workspace_conflict')
              const current = parseStoredWorkspace(record.data)
              const { data, keep } = reconcileProjects(writing, this.state.data, current)
              this.state = { data, status: 'saving' }
              this.lastSaved = current
              this.version = revision
              this.draftHistory.prune(keep)
              continue
            }
            this.version = revision
          }
        } else this.version = await this.db.save(this.version, JSON.stringify(writing))
        this.lastSaved = writing
      } catch (reason) {
        this.pending = true
        const conflict = String(reason).includes('workspace_conflict')
        this.publish({
          data: this.state.data,
          status: conflict ? 'conflict' : 'error',
          error: conflict
            ? '另一窗口或外部编辑器已修改工作区。本窗口的更改尚未保存。'
            : '无法保存。请检查可用空间和写入权限。',
        })
        return false
      }
    }
    this.publish({ data: this.state.data, status: 'ready' })
    return true
  }
  // The very first default project exists in memory until its first edit.
  // Opening its directory is also a request to persist that initial project.
  async persistProject() {
    if (!this.version && this.state.status === 'ready' && this.state.data) this.markPending(this.state.data)
    return this.flush()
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
    const ids = new Set([...base.projects, ...copies].map((p) => p.id))
    if (ids.size !== base.projects.length + copies.length || !copies.some((p) => p.id === active))
      throw new Error('项目副本标识冲突，请重新选择文件。')
    const append = (w: Workspace) => ({ ...w, active, projects: [...w.projects, ...copies] })
    return this.commitAddition(base, append, commit)
  }
  // Only publish prepared additions after a durable write. Reapply the same
  // additions, with the same IDs, to edits made during the write.
  async commitAddition(
    base: Workspace,
    apply: (w: Workspace) => Workspace,
    commit: Database['save'] = this.db.save,
  ) {
    if (this.state.status !== 'ready' || this.dirty() || this.state.data !== base)
      throw new Error('工作区已变化，请重新核对。')
    let failure: unknown
    this.writing = Promise.resolve()
      .then(async () => {
        let persisted = false
        try {
          const saved = apply(base)
          this.version = await commit(this.version, JSON.stringify(saved))
          persisted = true
          const live = this.state.data!
          this.state = { data: live === base ? saved : apply(live), status: 'saving' }
          this.lastSaved = saved
        } catch (e) {
          // A destination removed during the write cannot be rebased safely.
          // Keep both copies and the previous common ancestor for conflict review.
          failure = persisted
            ? new Error('新内容已保存，本窗口另有修改，请关闭预览后处理冲突。')
            : e || new Error('保存失败。')
          if (persisted || String(e).includes('workspace_conflict')) {
            this.publish({
              data: this.state.data,
              status: 'conflict',
              error: persisted
                ? '保存期间目标项目已变化，请核对两个版本。'
                : '另一窗口或外部编辑器已修改工作区。本窗口的更改尚未保存。',
            })
            return false
          }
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
  async conflictSnapshot() {
    const { data: local, status } = this.state
    if (!local || !this.lastSaved || status !== 'conflict' || this.resolving)
      throw Error('当前没有待处理的冲突。')
    return { local, saved: this.lastSaved, record: await this.db.load() }
  }
  async resolveConflict(plan: ConflictPlan) {
    const current = () => this.state.status === 'conflict' && this.state.data === plan.local
    if (this.resolving || this.writing || !current()) throw Error('当前草稿已变化，请重新核对。')
    this.resolving = true
    try {
      let version = plan.revision
      if (plan.added.length) {
        version = await this.db.save(plan.revision, JSON.stringify(plan.next))
      } else if ((await this.db.load()).revision !== plan.revision) throw Error('workspace_conflict')
      // A file import or an in-flight task can still finish while the dialog is open.
      if (!current())
        throw Error(
          plan.added.length
            ? '预览中的副本已保存。本窗口又有更改，请重新核对。'
            : '当前草稿已变化，请重新核对。',
        )
      this.version = version
      this.pending = false
      this.lastSaved = plan.next
      this.draftHistory.clear()
      this.publish({ data: plan.next, status: 'ready' })
    } finally {
      this.resolving = false
    }
  }
  dirty = () => this.pending || this.resolving || Boolean(this.writing)
}
