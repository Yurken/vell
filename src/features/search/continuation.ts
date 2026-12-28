import { paperTab, type Project, type Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { cacheEpoch } from './cache'
import { projectPassages, type Passage, type Scope } from './corpus'
import type { Ranked } from './ranking'
import { literalResolver } from './transfer'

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
      hit.studyId,
      hit.attachmentId,
      hit.noteId,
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

function matches(a: Passage, b: Passage) {
  const value = (item: Passage) => [
    item.id,
    item.material.text,
    item.material.source,
    item.extraSources,
    item.web,
    item.hit.passage,
    item.hit.review,
    item.hit.matrixCell,
  ]
  return JSON.stringify(value(a)) === JSON.stringify(value(b))
}

function isPage(item: Passage) {
  const anchor = item.material.source
  return !!anchor && item.id.startsWith(anchor.paperId + ':' + anchor.page + ':')
}

function resolver(project: Project) {
  const papers = new Map(project.papers.map((p) => [p.id, p]))
  const valid = (s: Source) => papers.has(s.paperId) && Number.isInteger(s.page) && s.page > 0
  let corpus: Map<string, Passage> | undefined
  let literal: ReturnType<typeof literalResolver> | undefined
  function resolve(item: Passage): Passage | undefined {
    const source = item.material.source
    if ((source && !valid(source)) || item.extraSources?.some((s) => !valid(s))) return
    if (source && isPage(item)) {
      // Paper IDs are the hashes of immutable PDF bytes. A keyword hit is a
      // smaller anchor inside the same page as its material, not the entire text.
      const at = item.hit.source
      if (
        !at ||
        at.paperId !== source.paperId ||
        at.page !== source.page ||
        item.hit.tab !== paperTab(source.paperId) ||
        item.material.text !== source.quote ||
        at.start === undefined ||
        at.end === undefined ||
        source.start === undefined ||
        source.end === undefined ||
        source.start < 0 ||
        item.id !== source.paperId + ':' + source.page + ':' + source.start ||
        !at.quote ||
        !source.quote.includes(at.quote) ||
        at.start < source.start ||
        at.end > source.end ||
        at.start >= at.end
      )
        return
      const label = papers.get(source.paperId)!.title + ' · 第 ' + source.page + ' 页'
      return { ...item, material: { ...item.material, label }, hit: { ...item.hit, category: label } }
    }
    let next: Passage | undefined
    if (item.literal) {
      literal ??= literalResolver(project)
      next = literal(item.hit)
    } else {
      corpus ??= new Map(projectPassages(project, 'all').map((candidate) => [candidate.id, candidate]))
      next = corpus.get(item.id)
    }
    return next && matches(item, next) ? next : undefined
  }
  return resolve
}

export function resumeSearch(project: Project) {
  const saved = sessions.get(project.id)
  if (!saved || saved.epoch !== cacheEpoch()) return
  const resolve = resolver(project)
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
    lost: saved.picked.length - picked.length,
  }
}
