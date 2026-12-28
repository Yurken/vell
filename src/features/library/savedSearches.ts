import type { Project } from '../../shared/model'
import type { Citation, DiscoveryFeed } from './types'
import { citationKey, previewRecords } from './records'

export type SavedSearch = NonNullable<Project['savedSearches']>[number]
const key = (query: string) => query.trim().replace(/\s+/gu, ' ').normalize('NFKC').toLowerCase()
export const savedTerm = (project: Project, query: string) =>
  project.savedSearches?.find((s) => key(s.query) === key(query))

// Keep the union: a paper that leaves Crossref's top 20 and later reappears is
// still known. Keep this fingerprint index independent of the local result cache.
export function recordResults(search: SavedSearch, records: Citation[]) {
  const seen = new Set(search.seen)
  for (const row of records) if (row.title.trim()) seen.add(citationKey(row))
  search.seen = [...seen]
  search.checked = Date.now()
}

export function followSearch(project: Project, query: string, records?: Citation[], picked?: string[]) {
  const term = query.trim()
  if (!term || term.length > 500 || savedTerm(project, term)) return
  const search: SavedSearch = { query: term, seen: [] }
  project.savedSearches = [search, ...(project.savedSearches ?? [])]
  project.activeSearch = term
  if (records) {
    stashResults(project, term, records)
    const feed = feedOf(project, term)
    if (feed && picked?.length) {
      const ids = new Set(picked)
      feed.picked = feed.records.map(citationKey).filter((id) => ids.has(id))
    }
  }
}
export function unfollowSearch(project: Project, query: string) {
  if (key(project.activeSearch ?? '') === key(query)) delete project.activeSearch
  project.discoveryFeeds = project.discoveryFeeds?.filter((r) => key(r.query) !== key(query))
  project.savedSearches = project.savedSearches?.filter((s) => key(s.query) !== key(query))
}

export function feedOf(project: Project, query: string) {
  return project.discoveryFeeds?.find((r) => key(r.query) === key(query))
}

function ensureFeed(project: Project, term: SavedSearch): DiscoveryFeed {
  const found = feedOf(project, term.query)
  if (found) return found
  const feed: DiscoveryFeed = { query: term.query, records: [], unread: [] }
  project.discoveryFeeds ??= []
  project.discoveryFeeds.push(feed)
  return feed
}

export function failedSearch(project: Project, query: string) {
  const saved = savedTerm(project, query)
  if (saved) ensureFeed(project, saved).failed = true
}

// Only followed queries retain a result cache. Each refresh replaces the latest
// window but keeps unfinished work even when a hit drops out of the first 20.
export function stashResults(project: Project, query: string, records: Citation[]) {
  const saved = savedTerm(project, query)
  if (!saved) return
  const feed = ensureFeed(project, saved)
  const seen = new Set(saved.seen)
  const pending = new Set(feed.unread)
  const picked = new Set(feed.picked)
  const previous = feed.records.map((item) => ({ ...item, id: citationKey(item) }))
  const latest = previewRecords({ papers: [] }, records)
    .filter((r) => r.status === 'new')
    .map((r) => r.item)
  const keep = new Set([...pending, ...picked])
  const result = new Map<string, Citation>()
  for (const { item, existing } of previewRecords({ papers: [], candidates: previous }, latest)) {
    if (existing) {
      keep.delete(existing.id)
      item.doi ||= existing.doi
      item.year ||= existing.year
      item.abstract ||= existing.abstract ?? ''
      item.authors ||= existing.authors
      item.venue ||= existing.venue
    }
    const id = citationKey(item)
    if (existing) {
      seen.add(id)
      if (pending.has(existing.id)) pending.add(id)
      if (picked.has(existing.id)) picked.add(id)
    } else if (!seen.has(id)) {
      pending.add(id)
    }
    result.set(id, item)
  }
  for (const item of feed.records) {
    const id = citationKey(item)
    if (keep.has(id) && !result.has(id)) result.set(id, item)
  }
  feed.records = [...result.values()]
  feed.unread = [...result.keys()].filter((id) => pending.has(id))
  feed.picked = [...result.keys()].filter((id) => picked.has(id))
  delete feed.failed
  recordResults(saved, feed.records)
  return seen
}
