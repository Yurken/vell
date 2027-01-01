import { identifierBoundary } from './identifiers'
import { measurementAt } from './measurements'

// Keep the start of a cut number with the next page. Limit each lookup to
// one page so a long unbroken table cannot force quadratic rescans.
export function contentBoundary(text: string, start: number, end: number) {
  if (end >= text.length) return text.length
  if (end <= start) return end
  const at = identifierBoundary(text, start, end)
  const left = Math.max(0, start - 1)
  const number = measurementAt(text.slice(left, at + 32), at - left)
  if (!number || number.start + left <= start) return at
  // A numeric suffix can belong to an experiment identifier.
  return identifierBoundary(text, start, number.start + left)
}

// Keep all offsets in the PDF text layer's original UTF-16 coordinate space.
export function sections(text: string, max = 460) {
  return Array.from(sectionRanges(text, max))
}

// Persisted annotation links validate both ends against these fixed ranges.
export function annotationSections(text: string) {
  return sectionRanges(text, 460, 0, false)
}

// Long tool reads can yield between ranges without retaining all the offsets.
// Overlap only on hard cuts so words straddling a boundary stay searchable.
export function* sectionRanges(text: string, max: number, overlap = 0, keepIdentifiers = true) {
  for (let from = 0; from < text.length; ) {
    let end = Math.min(text.length, from + max)
    let through = end
    if (end < text.length) {
      if (/[\uDC00-\uDFFF]/u.test(text[end])) end--
      const cut = text.slice(from, end).search(/[。！？.\n][^。！？.\n]{0,136}$/u)
      const soft =
        cut >= max / 2 &&
        !(keepIdentifiers && text[from + cut] === '.' && /[\d０-９]/.test(text[from + cut + 1]))
      if (soft) end = from + cut + 1
      if (keepIdentifiers) end = contentBoundary(text, from, end)
      through = end
      if (!soft && overlap) {
        through = Math.min(text.length, end + overlap)
        if (/[\uDC00-\uDFFF]/u.test(text[through])) through--
        if (keepIdentifiers) through = contentBoundary(text, end, through)
      }
    }
    const chunk = text.slice(from, through)
    if (chunk.trim())
      yield { start: from + chunk.length - chunk.trimStart().length, end: from + chunk.trimEnd().length }
    from = end
  }
}
