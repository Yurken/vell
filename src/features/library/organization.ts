import type { Project } from '../../shared/model'
import { entries, inFilter, type Entry } from './records'
import { filterPapers, tagsOf, type Extract } from './shared'
import { scopedEntries, type TopicIndex } from './topics'
import { firstPage } from './pagination'

export const orders = {
  default: '默认排序',
  'year-desc': '年份从新到旧',
  'year-asc': '年份从旧到新',
  title: '按标题',
  author: '按作者',
}
const normalize = (value: string) => value.normalize('NFKC').trim().toLowerCase()
const collator = new Intl.Collator('zh-Hans', { numeric: true, sensitivity: 'base' })
const year = (value: string) => Number(value.normalize('NFKC').match(/\d{4}/)?.[0]) || 0
export function sortEntries(items: Entry[], sort: Project['librarySort']) {
  if (!sort || sort === 'default') return items
  return items.slice().sort((a, b) => {
    if (sort === 'author') {
      const first = a.authors.trim(),
        second = b.authors.trim()
      const names = Number(!first) - Number(!second) || collator.compare(first, second)
      if (names) return names
    }
    if (sort === 'year-desc' || sort === 'year-asc') {
      const first = year(a.year),
        second = year(b.year)
      const years =
        Number(!first) - Number(!second) || (sort === 'year-desc' ? second - first : first - second)
      if (years) return years
    }
    return collator.compare(a.title, b.title)
  })
}

type Scope = Pick<
  Project,
  'filter' | 'papers' | 'candidates' | 'libraryFilter' | 'libraryTopic' | 'librarySort'
>
export function filterEntries(p: Scope, excerpts: Map<string, Extract[]>, index: TopicIndex) {
  const words = normalize(p.filter).split(/\s+/u).filter(Boolean)
  const books = !words.length
    ? (p.candidates ?? [])
    : (p.candidates ?? []).filter((item) => {
        const text = normalize(
          [
            item.title,
            item.doi,
            item.bibKey,
            item.authors,
            item.venue,
            item.year,
            item.tags,
            item.abstract,
            item.screening?.reason,
            ...(item.screeningHistory?.map((s) => s.reason) ?? []),
          ].join('\n'),
        )
        return words.every((w) => text.includes(w))
      })
  const allowed = scopedEntries(index, p.libraryTopic)
  const matches = [...books, ...filterPapers(p.papers, excerpts, p.filter)].filter(
    (item) => (!allowed || allowed.has(item.id)) && inFilter(item, p.libraryFilter),
  )
  return sortEntries(matches, p.librarySort)
}
export function clearFilters(p: Project) {
  firstPage(p)
  p.filter = ''
  p.libraryFilter = 'all'
  delete p.libraryTopic
}

export type BatchAction =
  | { type: 'attach' | 'detach'; topicId: string }
  | { type: 'add' | 'remove'; tags: string }
export function organize(p: Project, selection: Set<string>, action: BatchAction) {
  const items = entries(p).filter((item) => selection.has(item.id))
  if ('topicId' in action) {
    const topic = p.topics?.find((t) => t.id === action.topicId)
    if (!topic) return 0
    const current = new Set(topic.entryIds)
    let count = 0
    for (const { id } of items) {
      if (current.has(id) === (action.type === 'attach')) continue
      if (action.type === 'attach') current.add(id)
      else current.delete(id)
      count++
    }
    if (count) topic.entryIds = [...current]
    return count
  }
  const keys = tagsOf(action.tags)
  if (!keys.length) return 0
  const remove = new Set(keys.map(normalize))
  let count = 0
  for (const item of items) {
    const original = tagsOf(item.tags)
    const known = new Set(original.map(normalize))
    const additions = keys.filter((key) => {
      const folded = normalize(key)
      if (known.has(folded)) return false
      known.add(folded)
      return true
    })
    const after =
      action.type === 'remove'
        ? original.filter((key) => !remove.has(normalize(key)))
        : [...original, ...additions]
    if (after.length === original.length) continue
    item.tags = after.join('，')
    count++
  }
  return count
}
