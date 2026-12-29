import { paperTab, type Paper, type Source } from '../../shared/model'
import type { Hit } from '../workspace/find'

type Field = 'note' | 'quote'
export type AnnotationRecord = {
  id: string
  title: string
  hit: Omit<Hit, 'title'> & { annotationId: string; annotationField: Field; source: Source }
}

export function annotationKey(paperId: string, id: string, field: Field) {
  return 'annotation:' + JSON.stringify([paperId, id, field])
}

function shortTitle(title: string) {
  const text = title
    .slice(0, 56)
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
  return title.length <= 56 ? text : text.replace(/[\uD800-\uDBFF]$/u, '') + '…'
}

// Keep a snapshot of the original anchor, not a live reference to an edited mark.
// OCR corrections and page notes have no verbatim quote to synthesize.
function anchor(paperId: string, source: Source): Source | undefined {
  if (
    !source ||
    source.paperId !== paperId ||
    !Number.isSafeInteger(source.page) ||
    source.page < 1 ||
    typeof source.quote !== 'string'
  )
    return
  const { page, quote, rect, start, end, textRegion } = source
  if (
    (start !== undefined && (!Number.isSafeInteger(start) || start < 0)) ||
    (end !== undefined && (!Number.isSafeInteger(end) || end <= (start ?? 0)))
  )
    return
  const snapshot: Source = { paperId, page, quote }
  if (rect) {
    const { x, y, w, h } = rect
    if (
      ![x, y, w, h].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x + w > 1.000001 ||
      y + h > 1.000001
    )
      return
    snapshot.rect = { x, y, w, h }
  }
  if (start !== undefined) snapshot.start = start
  if (end !== undefined) snapshot.end = end
  if (typeof textRegion === 'boolean') snapshot.textRegion = textRegion
  return snapshot
}

export function* annotationRecords(paper: Paper): Generator<AnnotationRecord> {
  const marks = paper.annotations
  if (!marks?.length) return
  const ids = new Set<string>(),
    ambiguous = new Set<string>()
  for (const mark of marks) {
    if (ids.has(mark.id)) ambiguous.add(mark.id)
    ids.add(mark.id)
  }
  const name = shortTitle(paper.title)
  for (const [index, mark] of marks.entries()) {
    const { id, note } = mark
    if (typeof id !== 'string' || !id.trim() || ambiguous.has(id)) continue
    const source = anchor(paper.id, mark.source)
    if (!source) continue
    const quote = source.quote.trim()
    const position = ' · ' + name + ' · 第 ' + source.page + ' 页 · #' + (index + 1)
    const dest = { tab: paperTab(paper.id), annotationId: id, source }
    if (typeof note === 'string' && note.trim() && note.trim() !== quote) {
      const label = source.rect && !quote ? '框选标注' : '标注备注'
      yield {
        id: annotationKey(paper.id, id, 'note'),
        title: note,
        hit: { ...dest, annotationField: 'note', category: label + position },
      }
    }
    if (quote)
      yield {
        id: annotationKey(paper.id, id, 'quote'),
        title: source.quote,
        hit: { ...dest, annotationField: 'quote', category: '标注原文' + position },
      }
  }
}

export function annotationPattern(query: string) {
  return new RegExp(query.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&'), 'iu')
}

export function findAnnotations(paper: Paper, query: string): Hit[] {
  if (!paper.annotations?.length || !query.trim()) return []
  const pattern = annotationPattern(query)
  const hits: Hit[] = []
  for (const { hit, title } of annotationRecords(paper)) {
    const found = pattern.exec(title)
    if (!found) continue
    let start = Math.max(found.index - 28, 0),
      end = found.index + found[0].length + 84
    if (start > 0 && /[\uDC00-\uDFFF]/u.test(title[start])) start--
    if (end < title.length && /[\uDC00-\uDFFF]/u.test(title[end])) end++
    const text = (start ? '…' : '') + title.slice(start, end) + (end < title.length ? '…' : '')
    hits.push({ ...hit, title: text })
  }
  return hits
}

// Only index papers with a literal hit. Repeated hits from the same paper use this lookup.
export function annotationLookup(papers: Paper[]) {
  const byId = new Map(papers.map((p) => [p.id, p]))
  const cache = new Map<string, Map<string, AnnotationRecord>>()
  return (hit: Hit) => {
    const { source, annotationId: id, annotationField: field } = hit
    if (!source || !id || !field || hit.tab !== paperTab(source.paperId)) return
    const paper = byId.get(source.paperId)
    if (!paper) return
    let entries = cache.get(paper.id)
    if (!entries) {
      entries = new Map()
      for (const row of annotationRecords(paper)) entries.set(row.id, row)
      cache.set(paper.id, entries)
    }
    const row = entries.get(annotationKey(paper.id, id, field))
    if (!row || JSON.stringify(row.hit.source) !== JSON.stringify(source)) return
    return row
  }
}
