import type { Project } from '../../shared/model'
import type { Citation, DiscoveryFeed } from './types'
import { copyBib } from './bibMetadata'
import {
  batchRows,
  citationKey,
  copyCitation,
  datedTitle,
  doiKey,
  indexedMatches,
  sameCitation,
  titleKey,
} from './citationIdentity'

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

function uniqueBy(items: Citation[], identify: (item: Citation) => string | undefined) {
  const map = new Map<string, Citation | undefined>()
  for (const item of items) {
    const id = identify(item)
    if (id) map.set(id, map.has(id) ? undefined : item)
  }
  return map
}

// Reserve direct matches before attempting a one-to-one title/year migration.
// A renamed DOI that returns in the same window already owns its old choices.
function previousResult(previous: Citation[], latest: Citation[]) {
  const oldKeys = uniqueBy(previous, citationKey)
  const newKeys = uniqueBy(latest, citationKey)
  const oldTitles = uniqueBy(previous, datedTitle)
  const newTitles = uniqueBy(latest, datedTitle)
  const undated = new Set([...previous, ...latest].filter((r) => !datedTitle(r)).map(titleKey))
  return (item: Citation) => {
    const id = citationKey(item)
    const title = datedTitle(item)
    const direct = oldKeys.get(id)
    if (oldKeys.has(id))
      return direct && (doiKey(item) || title || sameCitation(item, direct)) ? direct : undefined
    if (!title || newTitles.get(title) !== item || undated.has(titleKey(item))) return
    const match = oldTitles.get(title)
    if (!match || (doiKey(item) && doiKey(match))) return
    const prior = citationKey(match)
    if (oldKeys.get(prior) === match && !newKeys.has(prior)) return match
  }
}

// Only followed queries retain a result cache. Each refresh replaces the latest
// window but keeps unfinished work even when a hit drops out of the first 20.
export function stashResults(project: Project, query: string, records: Citation[]) {
  const saved = savedTerm(project, query)
  if (!saved) return
  const feed = ensureFeed(project, saved)
  const seen = new Set(saved.seen)
  const previous = new Set(feed.records.map(citationKey))
  const pending = new Set(feed.unread.filter((id) => previous.has(id)))
  const picked = new Set(feed.picked?.filter((id) => previous.has(id)))
  const latest = batchRows(records, indexedMatches(feed.records))
    .filter((r) => r.status === 'new' || r.status === 'review')
    .map((r) => copyCitation(r.item))
  const match = previousResult(feed.records, latest)
  const keep = new Set([...pending, ...picked])
  const result = new Map<string, Citation>()
  for (const item of latest) {
    const existing = match(item)
    // A legacy key without a year or DOI cannot distinguish different records.
    // Never move an unfinished choice onto a different record under that key.
    if (!existing && keep.has(citationKey(item))) continue
    if (existing) {
      keep.delete(citationKey(existing))
      item.doi ||= existing.doi
      item.year ||= existing.year
      item.abstract ||= existing.abstract ?? ''
      item.authors ||= existing.authors
      item.venue ||= existing.venue
      item.bib ||= copyBib(existing.bib)
    }
    const id = citationKey(item)
    if (result.has(id)) continue
    if (existing) {
      seen.add(id)
      if (pending.has(citationKey(existing))) pending.add(id)
      if (picked.has(citationKey(existing))) picked.add(id)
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
