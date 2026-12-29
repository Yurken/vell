import { duplicateRunNames } from '../experiments/runNames'
import type { Project } from '../../shared/model'
import { rememberItem } from './recentItems'

export function isLatestRun(project: Project, id: string) {
  const latest = project.recentItems?.[0]
  return latest?.kind === 'run' && latest.id === id && project.recentRunIds?.[0] === id
}

// This list is independent of navigation history: opening a dialog must not
// discard Forward, and restoring a project must not reopen its last dialog.
export function rememberRun(project: Project, id: string) {
  if (!id || !project.runs.some((r) => r.id === id)) return
  rememberItem(project, { kind: 'run', id })
  const visits = new Set([id, ...(project.recentRunIds ?? [])])
  project.recentRunIds = [...visits].filter((key) => project.runs.some((r) => r.id === key)).slice(0, 4)
}

export function recentRun(project: Project, id: string) {
  const run = project.runs.find((r) => r.id === id)
  if (!run) return
  return {
    name: duplicateRunNames(project.runs).get(run.id) ?? (run.name || '未命名实验'),
    kind: '实验',
    key: 'run:' + run.id,
    detail: run.status ?? '已记录',
    place: { tab: 'experiments' as const, runId: id },
  }
}
