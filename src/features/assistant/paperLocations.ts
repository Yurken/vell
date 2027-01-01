import type { Project, Source } from '../../shared/model'
import { matrixCode } from '../library/matrixRequest'
import type { Material } from './materialScope'
import { chunk } from './projectTools'
import { openOriginal } from './studyFile'

// Only locator crosses the bridge before a tool call. The text and its local
// citation are snapshots of this request's selection, never a general PDF grant.
export type PaperLocation = {
  locator: {
    id: string
    title: string
    page: number
    selection?: true
    start?: number
    end?: number
    code?: string
  }
  text: string
  source?: Source
}

function titleOf(value: string) {
  const title = value.replace(/\s+/gu, ' ').trim()
  const name = /^(?:[a-z]:|file:|[\\/~])/i.test(title) ? title.split(/[\\/]/).at(-1) : title
  return name?.slice(0, 240).replace(/[\uD800-\uDBFF]$/, '') || '文献'
}

function original(item: Material) {
  const { source, text } = item
  if (item.pdfPage || (item.external && source && !source.quote)) return true
  // Notes, OCR transcriptions and draft edits may point at a PDF without
  // containing the paper's words. Never replace their contents with its quote.
  if (!source?.quote || item.passage || item.runId || item.originRunId || item.web) return false
  if (text.trim() === source.quote.trim()) return true
  return item.searchOrigin?.hit.annotationField === 'quote' && source.quote.includes(text)
}

export function locatePapers(
  project: Project,
  materials: Material[],
  page?: { number: number; title: string; text: string },
  source?: Source,
) {
  const direct: Material[] = []
  const locations: PaperLocation[] = []
  const locationIndices: number[] = []
  const textIndices: number[] = []
  function add(number: number, title: string, text: string, anchor?: Source, code?: string) {
    const paper = anchor && project.papers.find((p) => p.id === anchor.paperId)
    const locator: PaperLocation['locator'] = {
      id: 'L' + (locations.length + 1),
      title: titleOf(code ? title : paper?.title || title),
      page: number,
    }
    if (code) locator.code = code
    if (anchor?.quote) {
      locator.selection = true
      const { start, end } = anchor
      if (
        anchor.quote === text &&
        start !== undefined &&
        end !== undefined &&
        Number.isSafeInteger(start) &&
        Number.isSafeInteger(end) &&
        start >= 0 &&
        end > start
      ) {
        locator.start = start
        locator.end = end
      }
    }
    locations.push({ locator, text, source: paper && anchor?.page === number ? anchor : undefined })
  }

  if (page) add(page.number, page.title, source?.quote || page.text, source)
  for (const [i, item] of materials.entries()) {
    const number = item.source?.page ?? item.pdfPage
    if (!number || !original(item)) {
      direct.push(item)
      if (!item.image) textIndices.push(i)
      continue
    }
    locationIndices.push(i)
    // Preserve the matrix's anonymous paper numbering. Other labels can
    // contain verbatim text, so only use labels from known formats.
    const code = item.matrix ? matrixCode(item.label) : undefined
    const suffix = ' · 第 ' + number + ' 页'
    const name = code
      ? item.label.split(' · ')[1]
      : !item.source && item.pdfPage && item.label.endsWith(suffix)
        ? item.label.slice(0, -suffix.length).split(/[\\/]/).at(-1)
        : undefined
    add(number, name || '文献', item.text, item.source, code)
  }
  return { direct, locations, order: page ? undefined : [...locationIndices, ...textIndices] }
}

function checkLocation(locations: PaperLocation[], args: Record<string, unknown>) {
  const { id, offset = 0 } = args
  const entry = locations.find((item) => item.locator.id === id)
  if (!entry || Object.keys(args).some((key) => key !== 'id' && key !== 'offset'))
    throw Error('请使用本次提供的原文位置编号。')
  if (
    typeof offset !== 'number' ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset >= entry.text.length
  )
    throw Error('请从头读取或使用上次返回的 nextOffset。')
  return { entry, offset }
}

export function readLocation(locations: PaperLocation[], args: Record<string, unknown>) {
  const {
    entry: { locator, source, text },
    offset,
  } = checkLocation(locations, args)
  const part = chunk(text, offset)
  const cite =
    source?.quote && source.quote !== part.text
      ? { paperId: source.paperId, page: source.page, quote: part.text }
      : source
  return {
    result: { ...locator, ...part },
    label:
      '读取原文 · ' + locator.title + ' · 第 ' + locator.page + ' 页' + (locator.selection ? ' · 选区' : ''),
    sources: cite ? [cite] : undefined,
  }
}

// A grant for a selected range never upgrades to a whole-page grant. Read
// indexed project PDFs from the actual file on demand. Imported quotes and
// temporary selections without a project original remain bounded snapshots.
export function locationReader(project: Project, locations: PaperLocation[], signal: AbortSignal) {
  const docs = new Map<string, ReturnType<typeof openOriginal>>()
  return async (args: Record<string, unknown>) => {
    signal.throwIfAborted()
    const { entry } = checkLocation(locations, args)
    const src = entry.source
    const paper = src && project.papers.find((p) => p.id === src.paperId)
    if (
      !src ||
      !paper ||
      (src.quote && !entry.locator.selection) ||
      (src.quote && (entry.locator.start === undefined || entry.locator.end === undefined))
    )
      return readLocation(locations, args)
    let file = docs.get(paper.id)
    if (!file) {
      file = openOriginal(paper, signal)
      docs.set(paper.id, file)
    }
    const raw = await (await file).read(src.page)
    signal.throwIfAborted()
    const text = src.quote ? raw.slice(entry.locator.start, entry.locator.end) : raw
    if (text !== entry.text) throw Error('文件或选区已经变化，请重新选择。')
    return readLocation([{ ...entry, text }], args)
  }
}
