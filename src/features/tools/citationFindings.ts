import { blockSources, type Block, type Source, type Reference } from '../../shared/model'
import { hasCaption } from '../reader/captions'

export type CitationRepair = {
  source: Pick<Source, 'paperId' | 'page'>
  frozen?: Reference
  original?: boolean
  metadata?: boolean
  excerpt?: boolean
}

export function exactQuote(s: Source) {
  return (
    Number.isSafeInteger(s.page) &&
    s.page > 0 &&
    !!s.quote?.trim() &&
    (!s.rect || s.textRegion || hasCaption(s))
  )
}

type Page = {
  citation: Pick<Source, 'paperId' | 'page'>
  onlyPage: boolean
  noQuote: boolean
  invalidPage: boolean
}

// A page can have several selections. An excerpt can satisfy a bare page
// reference but cannot supply the missing caption of another selection.
export function citationPages(block: Block) {
  const pages = new Map<string, Page>()
  for (const source of blockSources(block)) {
    const { paperId, page } = source
    const key = paperId + ':' + page
    const row = pages.get(key) ?? {
      citation: { paperId, page },
      onlyPage: true,
      noQuote: false,
      invalidPage: !Number.isSafeInteger(page) || page < 1,
    }
    if (source.rect || source.quote?.trim()) row.onlyPage = false
    if (source.rect && !exactQuote(source)) row.noQuote = true
    pages.set(key, row)
  }
  return [...pages.values()]
}
