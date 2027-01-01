import { containsIdentifier } from './identifiers'
import { measurementQuery } from './measurements'
import { queryTerms, terms } from './ranking'

export type Overlap = {
  matchCaution?: 'title_only' | 'no_keywords' | 'few_keywords'
  sharedKeywords?: string[]
}

// Describe literal overlap in just the returned text. This is not an estimate
// of relevance: a good translation can share no words, and a different fact
// can use exactly the same words. Never copy extra text out of a record.
export function describeOverlap(query: string, snippet: string, title = ''): Overlap {
  if (!query.trim() || containsIdentifier(query) || measurementQuery(query)) return {}
  const literal = query.trim().normalize('NFKC').toLowerCase()
  if (snippet.normalize('NFKC').toLowerCase().includes(literal)) return {}
  const keys = queryTerms(query)
  if (!keys.size) return {}
  const body = new Set(terms(snippet))
  const common = [...keys].filter((word) => body.has(word))
  if (!common.length) {
    if (title.normalize('NFKC').toLowerCase().includes(literal) || terms(title).some((word) => keys.has(word)))
      return { matchCaution: 'title_only' }
    return { matchCaution: 'no_keywords' }
  }
  if (common.length <= 2 && keys.size >= 4 * common.length)
    return { matchCaution: 'few_keywords', sharedKeywords: common.filter((word) => word.length <= 32) }
  return {}
}

// Compute after deduplication and paging. Never infer that the original
// record, a different page or the project as a whole lacks the requested fact.
export function overlapPage<T extends { title?: string; snippet: string }>(query: string, rows: T[]) {
  const items = rows.map((row) => ({ ...row, ...describeOverlap(query, row.snippet, row.title) }))
  return {
    items,
    ...(items.length && items.every((item) => item.matchCaution) ? { limitedOverlap: true as const } : {}),
  }
}
