import type { Source } from '../../shared/model'

export type PdfAnnotation = { id: string; source: Source; note: string }

export interface ReaderProps {
  paperId: string
  data: Uint8Array
  page: number
  zoom: number
  focus?: Source
  scroll?: number
  onPage: (page: number) => void
  onZoom: (zoom: number) => void
  onScrollChange?: (fraction: number) => void
  onClip: (source: Source, text?: string) => void
  annotations?: PdfAnnotation[]
  excerpts?: Source[]
  onAnnotations?: (next: PdfAnnotation[]) => void
  onMore?: (source: Source) => void
  onAsk: (source: Source) => void
  onInsert: (source: Source, text?: string) => void
  onText: (text: string) => void
  onBack?: () => void
  backLabel?: string
}

export type Span = { start: number; end: number }
export type Run = Span & { index: number }
export type PageText = { text: string; runs: Run[] }
export type Match = Span & { page: number }
export type Rect = { left: number; top: number; width: number; height: number }
export type GlyphRun = Span & { node: Text }
export type TextMap = { text: string; runs: GlyphRun[]; layer: HTMLDivElement }
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

// PDF.js emits one span per text item, including unattached spans for empty strings.
// Offsets are UTF-16 offsets into the exact page text shared with the assistant.
export function indexPage(
  items: ReadonlyArray<{ str: string; hasEOL: boolean } | { type: string }>,
): PageText {
  const runs: Run[] = []
  let text = ''
  let index = 0
  for (const item of items) {
    if (!('str' in item)) continue
    const start = text.length
    text += item.str
    if (item.str) runs.push({ index, start, end: text.length })
    if (item.hasEOL) text += '\n'
    index++
  }
  return { text, runs }
}

// Search ignores typesetting whitespace and normalizes glyphs, but the result
// always points into the original, unmodified text (including ligatures).
function normalized(value: string, offsets?: number[]) {
  let result = ''
  let pos = 0
  for (const ch of value) {
    const token = ch
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\u00ad\u200b]/gu, '')
    result += token
    if (offsets) for (let i = 0; i < token.length; i++) offsets.push(pos)
    pos += ch.length
  }
  return result
}

export function findMatches(text: string, query: string, max = 5000): Span[] {
  const needle = normalized(query)
  if (!needle) return []
  const offsets: number[] = []
  const page = normalized(text, offsets)
  const matches: Span[] = []
  let cursor = 0
  while (matches.length < max) {
    const at = page.indexOf(needle, cursor)
    if (at < 0) break
    const start = offsets[at]
    const last = offsets[at + needle.length - 1]
    const end = last + ((text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1)
    if (matches.at(-1)?.start !== start) matches.push({ start, end })
    cursor = at + needle.length
  }
  return matches
}

export function locateSource(text: string, source: Source): { span?: Span; error?: string } {
  const { start, end, quote } = source
  if (!quote.trim()) return {}
  if (
    start !== undefined &&
    end !== undefined &&
    start >= 0 &&
    end <= text.length &&
    start < end &&
    normalized(text.slice(start, end)) === normalized(quote)
  )
    return { span: { start, end } }
  const matches = findMatches(text, quote, 2)
  if (matches.length === 1) return { span: matches[0] }
  return {
    error: matches.length ? '本页有多处相同引文，请核对原句。' : '已到原页，未找到匹配的原句。',
  }
}

export function sourceAt(paperId: string, page: number, text: string, span: Span): Source | null {
  const selected = text.slice(span.start, span.end)
  const start = span.start + selected.length - selected.trimStart().length
  const end = span.start + selected.trimEnd().length
  if (end <= start) return null
  return { paperId, page, start, end, quote: text.slice(start, end).replace(/\s+/gu, ' ') }
}
