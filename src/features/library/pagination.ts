import type { Project } from '../../shared/model'
import type { TopicRow } from './topics'
export const perPage = 50

export function pageOf<T>(items: T[], first: string | undefined, id: (item: T) => string) {
  const at = first ? items.findIndex((item) => id(item) === first) : 0
  const page = Math.floor(Math.max(0, at) / perPage) + 1
  const offset = (page - 1) * perPage
  return { page, visible: items.slice(offset, offset + perPage) }
}

export function firstPage(p: Project, tab: 'papers' | 'matrix' = 'papers') {
  if (p.libraryPage) delete p.libraryPage[tab]
  p.scrolls[tab] = 0
}

export function matchingTopics(rows: TopicRow[], collapsed: Set<string>, query: string) {
  const clean = (s: string) => s.trim().normalize('NFKC').toLowerCase()
  const terms = clean(query).split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    if (!terms.length) return !row.ancestors.some((id) => collapsed.has(id))
    const path = clean(row.path)
    return terms.every((term) => path.includes(term))
  })
}
