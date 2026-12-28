import type { Source } from '../../shared/model'
import { findMatches, sourceAt, type PdfAnnotation } from './shared'

// Only put numbered, line-initial titles in the candidate list. Page body
// references and lists of figures are not evidence of an adjacent image.
const pattern =
  /^(?:(?:supplementary|extended data)\s+)?(?:fig(?:ure)?\.?|tab(?:le)?\.?|[附补補]?[图圖表])\s*(?:[A-Z]\.?\s*)?(?:\d{1,4}(?:[.-]\d{1,3}){0,2}|[IVXLCDM]{1,6}|[一二三四五六七八九十百]{1,6})(?:\([a-z]\)|[a-z])?(?![.-]\d)(?=$|\s|[.:、—–-])\s*[.:、—–-]?\s*(.*)$/iu
const reference =
  /^(?:shows?|describes?|lists?|compares?|provides?|displays?|presents?|illustrates?|includes?|contains?|demonstrates?|depicts?|summari[zs]es?|reports?|gives?|reveals?|indicates?|plots?|is|are|was|were|and|or|in|of|for|to|through)\b|^(?:所示|中[的为有可所]|中，|中,|的|展示|说明|显示|给出|总结|列出|报告|比较了|为|與|与|和|或|是)/iu
function captionTitle(line: string) {
  if (line.length <= 480) return pattern.exec(line.trim().normalize('NFKC'))?.[1]?.trim()
}

function validTitle(title?: string) {
  if (!title || reference.test(title) || /(?:\.{3,}|…+|·{3,})\s*\d+\s*$/u.test(title)) return false
  return /^[^,;:，。；、]/u.test(title) && (title.match(/\p{L}/gu)?.length ?? 0) >= 2
}

export function looksLikeCaption(line: string) {
  return validTitle(captionTitle(line))
}

export function captionsOnPage(paperId: string, page: number, text: string) {
  const sources: Source[] = []
  let label: { start: number; end: number } | undefined
  for (const match of text.matchAll(/[^\r\n]+/gu)) {
    const line = match[0]
    const title = captionTitle(line)
    const end = match.index + line.length
    // IEEE-style tables often put the number alone on its own line.
    // Only join its immediate title, never a new label, body or page.
    const paired =
      label &&
      title === undefined &&
      line.length <= 200 &&
      /^\r?\n$/u.test(text.slice(label.end, match.index)) &&
      validTitle(line.trim())
    const start = label && paired ? label.start : match.index
    label = title === '' ? { start, end } : undefined
    if (paired || validTitle(title)) {
      const source = sourceAt(paperId, page, text, { start, end })
      if (source) sources.push(source)
    }
  }
  return sources
}

export function selectedText(source: Source, text: string, query: string) {
  if (!query.trim()) return []
  return findMatches(text, query, 60).flatMap((span) => {
    const original = sourceAt(source.paperId, source.page, text, span)
    return original ? [original] : []
  })
}

export function attachCaption(region: Source, caption: Source) {
  if (
    !region.rect ||
    region.page !== caption.page ||
    region.paperId !== caption.paperId ||
    !caption.quote.trim() ||
    caption.start === undefined ||
    caption.end === undefined ||
    caption.start < 0 ||
    caption.end <= caption.start ||
    caption.rect
  )
    return region
  return { ...region, quote: caption.quote, start: caption.start, end: caption.end }
}

export function removeCaption(region: Source): Source {
  if (!region.rect) return region
  return { paperId: region.paperId, page: region.page, rect: region.rect, quote: '' }
}

export function hasCaption(source: Source) {
  return !!source.rect && !!source.quote.trim() && source.start !== undefined && source.end !== undefined
}

export function annotationText({ source, note }: PdfAnnotation) {
  const value = note.trim()
  if (!hasCaption(source) || !value || value === source.quote) return value || source.quote
  return source.quote + '\n\n' + value
}

export function indexedCaptions(candidates: Source[], annotations: PdfAnnotation[]) {
  const linked = annotations.filter((mark) => hasCaption(mark.source))
  const rows: { source: Source; mark?: PdfAnnotation }[] = linked.map((mark) => ({
    source: mark.source,
    mark,
  }))
  const known = new Set(linked.map(({ source: s }) => s.page + '-' + s.start))
  for (const source of candidates) {
    if (!known.has(source.page + '-' + source.start)) rows.push({ source })
  }
  return rows.sort((a, b) => a.source.page - b.source.page || (a.source.start ?? 0) - (b.source.start ?? 0))
}
