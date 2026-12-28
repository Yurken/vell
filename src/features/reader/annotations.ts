import type { Source } from '../../shared/model'
import { clamp, locateSource, type PdfAnnotation, type TextMap, type Rect } from './shared'
import { marksForRange } from './selection'

export type Area = NonNullable<Source['rect']>
export type Point = { x: number; y: number }

export function frame(a: Point, b: Point): Area {
  const x = clamp(Math.min(a.x, b.x), 0, 1)
  const y = clamp(Math.min(a.y, b.y), 0, 1)
  return { x, y, w: clamp(Math.max(a.x, b.x), 0, 1) - x, h: clamp(Math.max(a.y, b.y), 0, 1) - y }
}

export function areaRect(area: Area, width: number, height: number): Rect | undefined {
  const { x, y, w, h } = area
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
  return { left: x * width, top: y * height, width: w * width, height: h * height }
}

export function anchorKey(source: Source) {
  const { paperId, page, start, end, quote, rect } = source
  return JSON.stringify([paperId, page, start, end, quote, rect?.x, rect?.y, rect?.w, rect?.h])
}

export function mapSource(map: TextMap, source: Source, bounds: DOMRect) {
  if (source.rect) {
    const area = areaRect(source.rect, bounds.width, bounds.height)
    return area ? [area] : []
  }
  const { span } = locateSource(map.text, source)
  return span ? marksForRange(map.runs, span, bounds) : []
}

export function markKey(s: Source) {
  // A saved excerpt can retain an earlier caption for the very same image.
  // Paint the region once without changing either stored citation.
  return s.rect ? anchorKey({ paperId: s.paperId, page: s.page, rect: s.rect, quote: '' }) : anchorKey(s)
}

export function pageMarks(paperId: string, page: number, annotations: PdfAnnotation[], excerpts: Source[]) {
  const marks = new Map<string, { source: Source; id?: string }>()
  const here = (source: Source) => source.paperId === paperId && source.page === page
  for (const source of excerpts) {
    if (here(source)) marks.set(markKey(source), { source })
  }
  for (const { source, id } of annotations) {
    if (here(source)) marks.set(markKey(source), { source, id })
  }
  return [...marks.values()]
}
