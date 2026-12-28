import type { Project } from '../../shared/model'
import type { Citation } from './types'
import { citationKey } from './records'

export type SavedSearch = NonNullable<Project['savedSearches']>[number]
const key = (query: string) => query.trim().replace(/\s+/gu, ' ').normalize('NFKC').toLowerCase()
export const savedTerm = (project: Project, query: string) =>
  project.savedSearches?.find((s) => key(s.query) === key(query))

// Keep the union: a paper that leaves Crossref's top 20 and later reappears is
// still known. Never store abstracts, screening reasons or queries from other projects.
export function recordResults(search: SavedSearch, records: Citation[]) {
  const seen = new Set(search.seen)
  for (const row of records) if (row.title.trim()) seen.add(citationKey(row))
  search.seen = [...seen]
  search.checked = Date.now()
}

export function followSearch(project: Project, query: string, records?: Citation[]) {
  const term = query.trim()
  if (!term || term.length > 500 || savedTerm(project, term)) return
  const search: SavedSearch = { query: term, seen: [] }
  if (records) recordResults(search, records)
  project.savedSearches = [search, ...(project.savedSearches ?? [])]
}
export function unfollowSearch(project: Project, query: string) {
  project.savedSearches = project.savedSearches?.filter((s) => key(s.query) !== key(query))
}
