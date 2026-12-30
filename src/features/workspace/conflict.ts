import type { Project, Workspace } from '../../shared/model'
import { copies } from '../backup/shared'
import { parseStoredWorkspace } from './parse'
import type { RecordState } from './storage'

export type ConflictPlan = {
  local: Workspace
  revision: number
  added: Project[]
  next: Workspace
  settingsChanged: boolean
}

function preferences(w: Workspace) {
  return JSON.stringify({ ...w, projects: undefined, active: undefined })
}
const busy = (w: Workspace) => w.projects.some((p) => p.messages.some((m) => m.busy))
export function prepareConflict({
  local,
  saved,
  record,
}: {
  local: Workspace
  saved: Workspace
  record: RecordState
}): ConflictPlan {
  if (!record.data) throw Error('未找到本机版本，请先导出草稿。')
  const remote = parseStoredWorkspace(record.data)
  if (busy(local) || busy(remote)) throw Error('仍有对话在生成。请在任务结束后重新核对。')
  const changed = local.projects.filter((p) => {
    const from = saved.projects.find((item) => item.id === p.id)
    if (p === from) return false
    const current = remote.projects.find((item) => item.id === p.id)
    const json = JSON.stringify(p)
    return json !== JSON.stringify(from) && json !== JSON.stringify(current)
  })
  const diff = preferences(local)
  const settingsChanged = diff !== preferences(saved) && diff !== preferences(remote)
  const base = { local, revision: record.revision, settingsChanged }
  if (!changed.length) return { ...base, next: remote, added: [] }
  const active = changed.find((item) => item.id === local.active)?.id ?? changed[0].id
  const next = copies(remote, { projects: changed, active }, '来自冲突草稿，尚未发送。')
  return {
    ...base,
    added: next.projects,
    next: { ...remote, active: next.active, projects: [...remote.projects, ...next.projects] },
  }
}
export function conflictError(e: unknown) {
  const message = e instanceof Error ? e.message : String(e)
  if (message.includes('workspace_conflict')) return '另一窗口或外部编辑器再次保存了更改。请重新核对。'
  return /[\u4e00-\u9fff]/.test(message) ? message : '未能处理冲突。草稿仍在本窗口，请检查本机存储后重试。'
}
