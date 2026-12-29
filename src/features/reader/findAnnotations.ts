import { areaRect } from './annotations'
import { findMatches, normalized, type FindHit, type PdfAnnotation } from './shared'

export type RemarkHit = { page: number; annotation: PdfAnnotation; snippet: string }
export type ReaderHit = FindHit | RemarkHit

// One stop per saved remark. The match offsets refer only to the remark,
// never to a selectable range in the PDF.
export function findAnnotations(
  annotations: PdfAnnotation[] | undefined,
  paperId: string | undefined,
  pages: number,
  query: string,
  limit: number,
): RemarkHit[] {
  const hits: RemarkHit[] = []
  if (!paperId || !annotations?.length || !query.trim()) return hits
  const ids = new Set<string>()
  const repeated = new Set<string>()
  for (const { id } of annotations) {
    if (ids.has(id)) repeated.add(id)
    ids.add(id)
  }
  for (const annotation of annotations) {
    if (hits.length === limit) break
    const { source, note, id } = annotation
    const { page, rect } = source
    if (
      !id ||
      repeated.has(id) ||
      source.paperId !== paperId ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > pages ||
      (rect && !areaRect(rect, 1, 1)) ||
      !note.trim() ||
      (source.quote && normalized(note) === normalized(source.quote))
    )
      continue
    const [at] = findMatches(note, query, 1)
    if (!at) continue
    const left = Math.max(0, at.start - 14)
    const right = Math.min(note.length, at.end + 28)
    const snippet = (left ? '…' : '') + note.slice(left, right) + (right < note.length ? '…' : '')
    hits.push({ page, annotation, snippet })
  }
  return hits
}

// Interleave marks with original text in reading order, starting on the page
// where the search began. Do not move an earlier stop as later pages arrive.
export function orderedHits(
  text: FindHit[],
  remarks: RemarkHit[],
  start: number,
  pages: number,
  scanned: number,
): ReaderHit[] {
  if (!remarks.length) return text
  const distance = (hit: ReaderHit) => (hit.page + pages - start) % pages
  const visible = remarks.filter((hit) => distance(hit) < scanned)
  if (!visible.length) return text
  return [...text, ...visible].sort((a, b) => distance(a) - distance(b))
}

export function hitKey(hit: ReaderHit) {
  return 'annotation' in hit ? 'note:' + hit.annotation.id : [hit.page, hit.start, hit.end].join(':')
}

export type FindCursor = { key: string; index: number }

export function hitIndex(hits: ReaderHit[], cursor?: FindCursor) {
  if (!cursor || !hits.length) return 0
  const index = hits.findIndex((hit) => hitKey(hit) === cursor.key)
  return index < 0 ? Math.min(cursor.index, hits.length - 1) : index
}
