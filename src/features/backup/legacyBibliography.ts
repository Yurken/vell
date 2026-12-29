import type { Reference } from '../../shared/model'
import { cleanDoi, parseBibliography } from '../library/bibliography'
import type { Citation } from '../library/types'
import type { Row } from './legacyShared'
import { tags } from './legacyShared'

type Lookup = Map<string, Row | null>
const doi = (s = '') => cleanDoi(s.trim()).toLowerCase()
const title = (s = '') => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
const exact = (t: string, year: string) => (year && title(t) ? year + '\n' + title(t) : '')

function add(index: Lookup, key: string, row: Row) {
  if (!key) return
  if (!index.has(key)) index.set(key, row)
  else if (index.get(key)?.pdfId !== row.pdfId) index.set(key, null)
}

export function legacyPapers(rows: Row[] = []) {
  const byDoi: Lookup = new Map()
  const byTitle: Lookup = new Map()
  const files = new Map<string, Row>()
  for (const row of rows) {
    if (!row.pdfId) continue
    files.set(row.pdfId, row)
    add(byDoi, doi(row.doi), row)
    add(byTitle, exact(row.title, row.year), row)
  }
  function resolve(c: Citation): Reference | undefined {
    const key = doi(c.doi)
    if (key && !/^10\.\d{4,9}\/\S+$/u.test(key)) return
    const row = key ? byDoi.get(key) : byTitle.get(exact(c.title, c.year))
    if (!row) return
    return {
      id: row.pdfId,
      title: c.title && c.title !== c.doi ? c.title : row.title || c.title,
      authors: c.authors || tags(row.authors),
      year: c.year || row.year || '',
      venue: c.venue || row.venue || '',
      doi: c.doi || row.doi || '',
      bibKey: c.bibKey,
      ...(c.bib && { bib: c.bib }),
    }
  }
  return { files, resolve }
}
export type LegacyPapers = ReturnType<typeof legacyPapers>

export function legacyKeys(raw: string, papers: LegacyPapers) {
  const keys = new Map<string, Reference | undefined>()
  if (!raw.trim()) return keys
  const seen = new Set<string>()
  const conflicts = new Set<string>()
  const aliases = new Map<string, string>()
  for (const item of parseBibliography(raw)) {
    const key = item.bibKey
    if (!key) continue
    const folded = key.toLowerCase()
    if (seen.has(folded)) conflicts.add(folded)
    seen.add(folded)
    const ref = papers.resolve(item)
    if (ref) {
      const prev = aliases.get(ref.id)
      if (prev && prev !== key) {
        conflicts.add(prev.toLowerCase())
        conflicts.add(folded)
      }
      aliases.set(ref.id, key)
    }
    keys.set(key, ref)
  }
  for (const key of keys.keys()) if (conflicts.has(key.toLowerCase())) keys.delete(key)
  return keys
}
