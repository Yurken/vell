import { cleanDoi } from './bibliography'
import { copyBib, sameBib } from './bibMetadata'
import { tagsOf } from './shared'
import type { Citation } from './types'

type Reference = Pick<Citation, 'doi' | 'title' | 'year'>
const fold = (value: string) => value.normalize('NFKC').toLowerCase()
export const doiKey = (item: Pick<Reference, 'doi'>) => fold(cleanDoi(item.doi.trim()))
export const titleKey = (item: Reference) => fold(item.title).replace(/[\p{P}\s]+/gu, '')
const yearKey = (item: Reference) => item.year.normalize('NFKC').trim()

// These keys are stored in old subscriptions. Do not repurpose them as proof
// that two entries with missing metadata represent the same work.
export function citationKey(item: Citation) {
  const doi = doiKey(item)
  return doi ? 'doi:' + doi : 'title:' + titleKey(item) + '|' + item.year
}

export function datedTitle(item: Reference) {
  const title = titleKey(item),
    year = yearKey(item)
  if (title && year) return JSON.stringify([title, year])
}

type CitationFields = Omit<Citation, 'abstract'> & { abstract?: string }
export function sameCitation(a: CitationFields, b: CitationFields) {
  return (
    sameBib(a.bib, b.bib) &&
    (['title', 'authors', 'year', 'doi', 'tags', 'abstract', 'venue', 'bibKey'] as const).every(
      (key) => (a[key] ?? '') === (b[key] ?? ''),
    )
  )
}

export function copyCitation(item: Citation): Citation {
  const { title, authors, year, doi, tags, abstract, venue, bibKey } = item
  return { title, authors, year, doi, tags, abstract, venue, bibKey, bib: copyBib(item.bib) }
}

function index<T>(map: Map<string, T[]>, key: string, item: T) {
  if (!key) return
  const list = map.get(key)
  if (list) list.push(item)
  else map.set(key, [item])
}

// Match an exact DOI first, even if someone has edited the displayed title.
// Title-only candidates are suggestions, never a licence to overwrite a record.
export function indexedMatches<T extends Reference>(items: T[]) {
  const byDoi = new Map<string, T[]>(),
    byTitle = new Map<string, T[]>()
  for (const item of items) {
    index(byDoi, doiKey(item), item)
    index(byTitle, titleKey(item), item)
  }
  const cache = new Map<string, T[]>()
  return (item: Reference): T[] => {
    const doi = doiKey(item)
    const exact = byDoi.get(doi)
    if (exact) return exact
    const title = titleKey(item)
    const pool = byTitle.get(title)
    if (!pool) return []
    const year = yearKey(item)
    const key = JSON.stringify([title, year, !!doi])
    const previous = cache.get(key)
    if (previous) return previous
    const matches = pool.filter(
      (other) => (!doi || !doiKey(other)) && (!year || !yearKey(other) || yearKey(other) === year),
    )
    cache.set(key, matches)
    return matches
  }
}

function enrich(target: Citation, other: Citation) {
  target.abstract ||= other.abstract
  target.bibKey ||= other.bibKey
  target.bib ||= copyBib(other.bib)
  target.doi ||= other.doi
  target.year ||= other.year
  target.authors ||= other.authors
  target.venue ||= other.venue
  target.tags = tagsOf([target.tags, other.tags].join(',')).join('，')
}

type BatchRow = { item: Citation; status: 'new' | 'duplicate' | 'incomplete' | 'review'; competing?: boolean }

// Inspect the entire batch before enriching any entry. An unnumbered record
// must not donate its abstract to whichever of two distinct DOIs came first.
export function batchRows(
  records: Citation[],
  match: (item: Citation) => Reference[],
  cached = false,
): BatchRow[] {
  const dois = new Map<string, Set<string>>()
  const titles = new Map<string, number>()
  const undated = new Set<string>()
  for (const item of records) {
    const title = titleKey(item)
    if (!title) continue
    titles.set(title, (titles.get(title) ?? 0) + 1)
    const key = datedTitle(item),
      doi = doiKey(item)
    if (!key) undated.add(title)
    if (key && doi) {
      const set = dois.get(key) ?? new Set<string>()
      set.add(doi)
      dois.set(key, set)
    }
  }
  const groups = new Map<string, Citation>()
  return records.map((item) => {
    const doi = doiKey(item),
      title = titleKey(item),
      dated = datedTitle(item)
    if (!item.title.trim() || (!title && !doi)) return { item, status: 'incomplete' }
    const possible = dated ? dois.get(dated) : undefined
    const competing = (possible?.size ?? 0) > 1 || (undated.has(title) && (titles.get(title) ?? 0) > 1)
    if (!doi && competing) return { item, status: 'review' }
    if (!doi && possible) {
      // Cached records may include a separately retained unresolved choice.
      // Do not re-collapse it when one of the competing DOIs leaves the feed.
      const options = match(item)
      const other = options[0]
      if (
        cached ||
        options.length > 1 ||
        (other && (!datedTitle(other) || (doiKey(other) && !possible.has(doiKey(other)))))
      )
        return { item, status: 'review' }
    }
    const resolved = doi || possible?.values().next().value
    const key = resolved ? 'doi:' + resolved : 'title:' + (dated ?? title)
    const prior = groups.get(key)
    if (prior) {
      enrich(prior, item)
      return { item, status: 'duplicate' }
    }
    const copy = copyCitation(item)
    groups.set(key, copy)
    return { item: copy, status: 'new', competing }
  })
}
