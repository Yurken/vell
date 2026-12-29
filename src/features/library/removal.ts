import { paperTab, type Paper, type Place, type Project } from '../../shared/model'
export { paperImpact } from './paperImpact'

type Nav = Pick<Place, 'focus' | 'peek' | 'split' | 'returnTo'>
function detach(place: Nav, id: string) {
  if (place.returnTo === paperTab(id)) delete place.returnTo
  if (place.focus?.paperId === id) delete place.focus
  if (place.peek?.paperId === id) delete place.peek
  if (place.split?.paperId === id) delete place.split
}

// Only change the current project's live library and navigation. Citations,
// snapshots and related-version links continue to refer to the same PDF hash.
export function removePaper(p: Project, id: string, now = Date.now()): boolean {
  const position = p.papers.findIndex((item) => item.id === id)
  if (position < 0 || p.removedPapers?.some((row) => row.paper.id === id)) return false
  const [paper] = p.papers.splice(position, 1)
  const topicIds: string[] = []
  for (const topic of p.topics ?? []) {
    if (!topic.entryIds.includes(id)) continue
    topicIds.push(topic.id)
    topic.entryIds = topic.entryIds.filter((key) => key !== id)
  }
  const compared = p.comparisonIds?.includes(id)
  if (compared) p.comparisonIds = p.comparisonIds?.filter((key) => key !== id)
  ;(p.removedPapers ??= []).unshift({ paper, removed: now, position, topicIds, compared })

  const tab = paperTab(id)
  detach(p, id)
  if (p.lastSplit?.paperId === id) {
    delete p.lastSplit
    delete p.pausedSplitDraftId
  }
  if (p.recentSplits) p.recentSplits = p.recentSplits.filter((s) => s.paperId !== id)
  if (p.view === tab) p.view = 'papers'
  p.tabs = p.tabs.filter((t) => t !== tab)
  if (!p.tabs.includes(p.view)) p.tabs.push(p.view)
  if (p.pinned) p.pinned = p.pinned.filter((t) => t !== tab)
  if (p.recent) p.recent = p.recent.filter((t) => t !== tab)
  delete p.scrolls[tab]
  if (p.history)
    for (const dir of ['back', 'forward'] as const) {
      p.history[dir] = p.history[dir].filter((place) => place.tab !== tab)
      for (const place of p.history[dir]) detach(place, id)
    }
  return true
}

export function restorePaper(p: Project, id: string): Paper | undefined {
  const active = p.papers.find((item) => item.id === id)
  if (active) return active
  const entry = p.removedPapers?.find((row) => row.paper.id === id)
  if (!entry) return
  const { paper, position, topicIds, compared } = entry
  p.papers.splice(Math.max(0, Math.min(position ?? 0, p.papers.length)), 0, paper)
  p.removedPapers = p.removedPapers?.filter((row) => row.paper.id !== id)
  const prior = new Set(topicIds)
  for (const topic of p.topics ?? []) {
    if (prior.has(topic.id) && !topic.entryIds.includes(id)) topic.entryIds.push(id)
  }
  if (compared && paper.screening?.status !== 'excluded' && !p.comparisonIds?.includes(id)) {
    ;(p.comparisonIds ??= []).push(id)
  }
  return paper
}
