import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api'
import type { LineTranslation, Source } from '../../shared/model'
import { locateSource, sourceAt, type PageText, type Span } from './shared'

export type PdfLine = Span & { left: number; right: number; baseline: number; em: number }
export type LineSource = LineTranslation['source']

// PDF.js may split one line into fonts, ligatures and individual words. Use
// the physical baseline and column breaks while retaining indexPage offsets.
export function pdfLines(items: TextContent['items'], indexed: PageText, viewport: { transform: number[] }) {
  const parts = items.filter((item): item is TextItem => 'str' in item)
  const [a, b, c, d, e, f] = viewport.transform
  const scale = Math.hypot(a, b)
  const lines: PdfLine[] = []
  let line: PdfLine | undefined
  for (const { start, end, index } of indexed.runs) {
    const part = parts[index]
    if (!part.str.trim()) continue
    const [tx, ty, , , x, y] = part.transform
    const em = part.height * scale
    const dx = a * tx + c * ty
    const dy = b * tx + d * ty
    if (!(em > 0 && dx > 0) || Math.abs(dy) > dx * 0.08 || part.dir === 'ttb') {
      line = undefined
      continue
    }
    const left = a * x + c * y + e
    const right = left + part.width * scale
    const baseline = b * x + d * y + f
    const size = Math.max(em, line?.em ?? 0)
    if (
      line &&
      Math.abs(baseline - line.baseline) <= size * 0.45 &&
      left - line.right <= size * 1.35 &&
      right >= line.left - size * 0.5
    ) {
      line.left = Math.min(line.left, left)
      line.right = Math.max(line.right, right)
      if (em > line.em) {
        line.em = em
        line.baseline = baseline
      }
      line.end = end
    } else {
      line = { start, end, left, right, baseline, em }
      lines.push(line)
    }
  }
  return lines
}

export function selectedLines(
  source: Source,
  { text, lines }: { text: string; lines?: PdfLine[] },
): LineSource[] {
  const { span } = locateSource(text, source)
  if (
    !span ||
    !lines ||
    (source.start !== undefined && (source.start !== span.start || source.end !== span.end))
  )
    throw Error('无法定位选区，请重新选择原文。')
  const result: LineSource[] = []
  let cursor = span.start
  for (const line of lines) {
    if (line.start >= span.end) break
    if (line.end <= span.start) continue
    if (text.slice(cursor, line.start).trim()) break
    const fragment = sourceAt(source.paperId, source.page, text, {
      start: Math.max(line.start, span.start),
      end: Math.min(line.end, span.end),
    })
    if (fragment) result.push({ ...fragment, start: fragment.start!, end: fragment.end! })
    cursor = Math.min(line.end, span.end)
  }
  if (!result.length || text.slice(cursor, span.end).trim())
    throw Error('选区含无法逐行定位的文字，请选择横排正文。')
  return result
}

// Keep a sentence together across visual line breaks. Only page boundaries
// need separate anchors, so each page can be rendered independently.
export function translationSource(source: Source, map: { text: string; lines?: PdfLine[] }): LineSource {
  const parts = selectedLines(source, map)
  const start = parts[0].start
  const end = parts.at(-1)!.end
  return { ...parts[0], start, end, quote: map.text.slice(start, end).replace(/\s+/gu, ' ') }
}
