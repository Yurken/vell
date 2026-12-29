import type { Project } from '../../shared/model'
import { addCandidates, citationKey, previewRecords, type ImportRow } from './records'
import { sameCitation } from './citationIdentity'
import { feedOf, savedTerm } from './savedSearches'
import { effectiveSelection } from './shared'
import type { Citation, DiscoveryFeed, DiscoveryScope } from './types'

export const scopeLabels: Record<DiscoveryScope, string> = {
  all: '全部结果',
  unread: '未读',
  new: '可加入',
  abstract: '仅摘要',
  metadata: '仅书目',
  full: '已有全文',
}

export function resultAccess(row: ImportRow) {
  if (row.status === 'paper') return 'full'
  return row.item.abstract.trim() || row.existing?.abstract?.trim() ? 'abstract' : 'metadata'
}

export function inScope(row: ImportRow, scope: DiscoveryScope, unread: Set<string>) {
  if (scope === 'all') return true
  if (scope === 'unread') return unread.has(citationKey(row.item))
  if (scope === 'new') return row.status === 'new'
  return resultAccess(row) === scope
}

export function markRead(feed: DiscoveryFeed, keys: string[], read = true) {
  const unread = new Set(feed.unread)
  for (const key of keys) {
    if (read) unread.delete(key)
    else unread.add(key)
  }
  feed.unread = [...unread]
}

// Only include rows that were visible in the chosen scope and still eligible
// when confirmed. Existing selections and manual edits survive follow-up imports.
export function addSelection(project: Project, rows: Citation[], compare: boolean, query?: string) {
  const feed = query && savedTerm(project, query) ? feedOf(project, query) : undefined
  if (query && !feed) return 0
  if (feed) {
    // Check the complete current window before narrowing to the submitted
    // selection. A single stale row may look unique in isolation.
    const current = new Map<string, Citation | undefined>()
    for (const row of previewRecords(project, feed.records, true)) {
      const key = citationKey(row.item)
      current.set(key, row.status === 'new' && !current.has(key) ? row.item : undefined)
    }
    rows = rows.filter((item) => {
      const live = current.get(citationKey(item))
      return live && sameCitation(live, item)
    })
  }
  const eligible = previewRecords(project, rows)
    .filter((r) => r.status === 'new')
    .map((r) => r.item)
  if (!eligible.length) return 0
  const { filter, libraryTopic, libraryFilter } = project
  const count = addCandidates(project, eligible)
  if (feed) {
    const imported = new Set(eligible.map(citationKey))
    markRead(feed, [...imported])
    feed.picked = feed.picked?.filter((id) => !imported.has(id))
    project.activeSearch = feed.query
  }
  if (compare && count) {
    Object.assign(project, { filter, libraryTopic, libraryFilter })
    const ids = effectiveSelection(project)
    for (const candidate of project.candidates!.slice(0, count)) ids.add(candidate.id)
    project.comparisonIds = [...ids]
  }
  return count
}
