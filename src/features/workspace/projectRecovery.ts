import { interruptReceipts } from '../assistant/checkpoints'
import type { Workspace, Project } from '../../shared/model'
import { workspaceDelta } from './projectDelta'

// An interrupted stream may come from a previous launch, or another window.
// Only a task that is still owned by this instance can continue streaming here.
export function recoverSession(data: Workspace, owned?: Workspace) {
  let changed = false
  const projects = data.projects.map((p, i) => {
    if (!p.messages.some((m) => m.busy)) return p
    const local = owned?.projects[i]
    const messages = p.messages.map((m) => {
      if (
        !m.busy ||
        (local?.id === p.id &&
          local.messages.some(
            (active) => active.id === m.id && active.busy && active.sessionId === m.sessionId,
          ))
      )
        return m
      changed = true
      const stopped = {
        ...m,
        receipts: m.receipts?.map((r) => ({ ...r })),
        busy: false,
        error: '任务已中断，已保留部分结果',
      }
      interruptReceipts(stopped)
      return stopped
    })
    return { ...p, messages }
  })
  return changed ? { ...data, projects } : data
}

export function reconcileProjects(writing: Workspace, live: Workspace, record: Workspace) {
  const remote = recoverSession(record, writing)
  const changes = workspaceDelta(writing, remote)
  const pending = workspaceDelta(writing, live)
  if (!changes || !pending) throw Error('workspace_conflict')
  const remoteIds = new Set(changes.updates.map((u) => u.id))
  if (pending.updates.some((u) => remoteIds.has(u.id))) throw Error('workspace_conflict')
  const keep: Project[] = []
  const projects = live.projects.map((p, i) => {
    if (remoteIds.has(p.id)) return remote.projects[i]
    keep.push(p)
    return p
  })
  return { data: { ...live, projects }, keep }
}
