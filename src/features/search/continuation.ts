import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { cacheEpoch } from './cache'
import type { Passage, Scope } from './corpus'
import type { Ranked } from './ranking'
import { resolvePassages } from './resolvePassages'

export type Result = { hit: Hit; item?: Passage; match?: string }
export type SearchState = {
  q: string
  scope: Scope
  include: boolean
  selected: string
  advanced: boolean
  paused: boolean
  expanded?: Passage
  visited?: Passage
  splitIndex?: number
  current?: string
  staleCurrent?: boolean
  top: number
  ranked?: Ranked[]
  picked: Passage[]
}

// In memory only. Never retain a Project, model configuration, PDF index or
// private logs. An explicit dismissal or index purge ends the session.
const sessions = new Map<string, SearchState & { epoch: number }>()

export function forgetSearch(id?: string) {
  if (id) sessions.delete(id)
  else sessions.clear()
}

export function saveSearch(id: string, state: SearchState) {
  sessions.set(id, structuredClone({ ...state, epoch: cacheEpoch() }))
}

export function resultKey({ hit, item }: Result) {
  return (
    item?.id ??
    JSON.stringify([
      hit.tab,
      hit.tool,
      hit.passage?.blockId,
      hit.studyId,
      hit.attachmentId,
      hit.noteId,
      hit.mindMapId,
      hit.mindNodeId,
      hit.plotId,
      hit.draftId,
      hit.runId,
      hit.candidateId,
      hit.planId,
      hit.review,
      hit.matrixCell,
      hit.submissionField,
      hit.source,
      hit.title,
    ])
  )
}

export function resumeSearch(project: Project) {
  const saved = sessions.get(project.id)
  if (!saved || saved.epoch !== cacheEpoch()) return
  const resolve = resolvePassages(project)
  const picked = saved.picked.flatMap((item) => resolve(item) ?? [])
  const ranked = saved.ranked?.flatMap((item) => {
    const next = resolve(item)
    return next ? [{ ...next, match: item.match }] : []
  })
  const removed = !!saved.selected && !project.papers.some((p) => p.id === saved.selected)
  const visited = saved.visited && resolve(saved.visited)
  const expanded = saved.expanded && resolve(saved.expanded)
  return {
    ...saved,
    include: !removed && !!project.papers.length && saved.include,
    selected: removed ? '' : saved.selected,
    picked,
    ranked,
    expanded,
    visited,
    splitIndex: expanded ? saved.splitIndex : undefined,
    current: saved.visited && !visited ? undefined : saved.current,
    staleCurrent: !!saved.staleCurrent || (!!saved.visited && !visited),
    lost: saved.picked.length - picked.length,
  }
}
