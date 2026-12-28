import { uid, type Source } from '../../shared/model'
import { anchorKey } from './annotations'
import type { PdfAnnotation } from './shared'

export type InkColor = NonNullable<PdfAnnotation['color']>
export type TextStyle = 'highlight' | 'underline' | 'strike'
export type Shape = 'area' | 'rectangle' | 'ellipse'
export type MarkStyle = TextStyle | Shape | 'page'

export const labels: Record<MarkStyle, string> = {
  area: '框选',
  rectangle: '矩形',
  ellipse: '椭圆',
  highlight: '高亮',
  underline: '下划线',
  strike: '删除线',
  page: '整页备注',
}
export const colors: Record<InkColor, string> = {
  amber: '黄色',
  green: '绿色',
  blue: '蓝色',
  rose: '红色',
  purple: '紫色',
}

// Legacy annotations infer their appearance from the anchor. Never draw a
// shape against text offsets or infer quoted words from a page-level note.
export function styleOf({ source, kind }: PdfAnnotation): MarkStyle {
  if (source.rect && source.textRegion) return kind === 'underline' || kind === 'strike' ? kind : 'highlight'
  if (source.rect) return kind === 'ellipse' || kind === 'rectangle' ? kind : 'area'
  if (!source.quote.trim()) return 'page'
  return kind === 'underline' || kind === 'strike' ? kind : 'highlight'
}

export function colorOf(entry: PdfAnnotation) {
  return entry.color ?? (entry.source.rect && !entry.source.textRegion ? 'blue' : 'amber')
}

export function styleFields(style: MarkStyle, color: InkColor) {
  const kind: PdfAnnotation['kind'] = style === 'area' || style === 'page' ? undefined : style
  return { kind, color }
}

// One undo entry covers both pages of a selection. Re-styling the same
// anchor retains its ID and note, including annotations from older projects.
export function paintText(
  annotations: PdfAnnotation[],
  sources: Source[],
  style: TextStyle,
  color: InkColor,
) {
  const next = [...annotations]
  const keys = new Map(annotations.map((a, i) => [anchorKey(a.source), i]))
  for (const source of sources) {
    if (source.rect || !source.quote.trim()) continue
    const key = anchorKey(source)
    const index = keys.get(key) ?? next.length
    const item = next[index] ?? { id: uid(), source, note: '' }
    next[index] = { ...item, ...styleFields(style, color) }
    keys.set(key, index)
  }
  return next
}

export function groupAnnotations(annotations: PdfAnnotation[], currentPage: number, currentOnly: boolean) {
  const pages = new Map<number, PdfAnnotation[]>()
  for (const mark of annotations) {
    const n = mark.source.page
    if (currentOnly && n !== currentPage) continue
    const rows = pages.get(n) ?? []
    rows.push(mark)
    pages.set(n, rows)
  }
  return [...pages].sort(([a], [b]) => a - b)
}
