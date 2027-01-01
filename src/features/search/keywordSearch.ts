import { keywordRanker } from './ranking'
import { sectionRanges } from './sections'

export type SearchRecord<T> = { record: T; title: string; text: string; identifierTitle?: string }
export type Match<T> = { record: T; offset: number; snippet: string; identifierTitle?: string }

export function* excerpts(text: string) {
  let empty = true
  for (const { start, end } of sectionRanges(text, 360, 56)) {
    empty = false
    yield { offset: start, snippet: text.slice(start, end) }
  }
  if (empty) yield { offset: 0, snippet: '' }
}

// Use each caller's authorized projection. Rank passages across the whole scope
// before paging, keeping only the best passage for each record.
export async function keywordSearch<T>(query: string, rows: Iterable<SearchRecord<T>>, check: () => void) {
  if (!query.trim() || query.length > 256) throw Error('关键词查询需要 1 到 256 个字符。')
  const ranker = keywordRanker<Match<T>>(query)
  let scanned = 0
  check()
  for (const { record, title, text, identifierTitle = title } of rows) {
    let first = true
    for (const { offset, snippet } of excerpts(text)) {
      if (++scanned % 128 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        check()
      }
      ranker.add(snippet, { record, offset, snippet, identifierTitle }, first ? title : undefined, identifierTitle)
      first = false
    }
  }
  check()
  const best = new Map<T, Match<T>>()
  for (const { value } of ranker.rank()) {
    if (!best.has(value.record)) best.set(value.record, value)
  }
  return [...best.values()]
}
