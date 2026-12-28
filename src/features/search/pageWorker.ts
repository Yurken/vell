import { exactPages } from './corpus'
import type { IndexedPaper } from './useFullText'

let originals: IndexedPaper[] = []
self.onmessage = (e: MessageEvent<{ papers?: IndexedPaper[]; query?: string; key: number; cap: number }>) => {
  const { key, papers, query, cap } = e.data
  if (papers) originals = papers
  if (query) self.postMessage({ key, items: exactPages(originals, query, cap) })
}
