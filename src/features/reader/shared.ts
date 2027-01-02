import type { ReactNode } from 'react'
import type { AnnotationLink, Paper, Prepare, Source, StudyRecord } from '../../shared/model'

export type PdfAnnotation = NonNullable<Paper['annotations']>[number]

export interface ReaderProps {
  lineTranslations?: Paper['lineTranslations']
  changeTranslations?: (change: import('./lineTranslations').TranslationChange) => void
  translationModel?: import('./LineTranslationDialog').TranslationModel
  studyRunner?: import('../assistant/useAssistant').Assistant['studyRunner']
  studies?: Paper['studies']
  studyId?: string
  studyPage?: number
  studyUsage?: (record: StudyRecord) => number
  matrixAction?: (source: Source, text: string) => ReactNode
  premiseAction?: (source: Source, close: () => void) => ReactNode
  studyAction?: (record: StudyRecord, page: number | undefined, close: () => void) => ReactNode
  consumedStudy?: () => void
  figureModel?: import('./guide/request').FigureModel
  saveFigure?: (record: StudyRecord) => void
  deleteStudy?: (id: string) => void
  paperId: string
  data: Uint8Array
  page: number
  zoom: number
  spread?: boolean
  onSpread?: (enabled: boolean) => void
  title?: string
  prepare?: Prepare
  focus?: Source
  scroll?: number
  onPage: (page: number) => void
  onZoom: (zoom: number) => void
  onScrollChange: (page: number, fraction: number) => void
  onClip: (source: Source, text?: string, link?: AnnotationLink) => void
  annotations?: PdfAnnotation[]
  remarkSide?: Paper['remarkSide']
  onRemarkSide?: (side: Paper['remarkSide']) => void
  split?: boolean
  excerpts?: Source[]
  onAnnotations?: (next: PdfAnnotation[]) => void
  onMore?: (source: Source) => void
  onAsk: (source: Source) => void
  onInsert: ReaderProps['onClip']
  onUses?: (paperId: string, id: string) => void
  onBack?: () => void
  onReferences?: (page: number, count: number) => void
  backLabel?: string
}

export type Span = { start: number; end: number }
export type Run = Span & { index: number }
export type PageText = { text: string; runs: Run[] }
export type Match = Span & { page: number }
export type FindHit = Match & { continuation?: Match }
export type Rect = { left: number; top: number; width: number; height: number }
export type GlyphRun = Span & { node: Text }
export type TextMap = {
  text: string
  runs: GlyphRun[]
  layer: HTMLDivElement
  lines?: import('./pdfLines').PdfLine[]
}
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
export function normalized(value: string, offsets?: number[]) {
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

export function searchablePage(text: string, page: number) {
  const offsets: number[] = []
  return { text, page, offsets, value: normalized(text, offsets) }
}
type SearchablePage = ReturnType<typeof searchablePage>

function originalSpan({ text, offsets }: SearchablePage, index: number, length: number): Span {
  const last = offsets[index + length - 1]
  return { start: offsets[index], end: last + ((text.codePointAt(last) ?? 0) > 0xffff ? 2 : 1) }
}

// A search can start at the end of one page and finish at the start of
// the next. Keep the two offsets independent so each part can be cited.
export function boundaryHit(left: SearchablePage, right: SearchablePage, query: string): FindHit | undefined {
  if (left.page + 1 !== right.page) return
  const needle = normalized(query)
  if (needle.length < 2) return
  const a = left.value.slice(1 - needle.length)
  const b = right.value.slice(0, needle.length - 1)
  const start = (a + b).indexOf(needle)
  if (start < 0) return
  const firstLength = a.length - start
  return {
    page: left.page,
    ...originalSpan(left, left.value.length - firstLength, firstLength),
    continuation: { page: right.page, ...originalSpan(right, 0, needle.length - firstLength) },
  }
}

export function findMatches(text: string, query: string, max = 5000) {
  return findInPage(searchablePage(text, 1), query, max)
}

export function findInPage(source: SearchablePage, query: string, max: number): Span[] {
  const needle = normalized(query)
  if (!needle) return []
  const matches: Span[] = []
  let cursor = 0
  while (matches.length < max) {
    const at = source.value.indexOf(needle, cursor)
    if (at < 0) break
    const span = originalSpan(source, at, needle.length)
    if (matches.at(-1)?.start !== span.start) matches.push(span)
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
