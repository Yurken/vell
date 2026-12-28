import type { Source } from '../../shared/model'
import { sourceAt } from '../reader/shared'

const compact = (text: string) => text.replace(/\s+/gu, '')
const quote = (text: string) => text.trim().replace(/\s+/gu, ' ')
export const maxPages = 320
export const maxChars = 4 * 1024 ** 2
export const pageLimit = 160000
export type ReadVersion = {
  from: string
  to: string
  old: Map<number, string>
  pages: string[]
  ends: number[]
  text: string
}
export type Match = { candidate?: Source; reason: string }

export function versionIssue(source: Source) {
  if (source.textRegion) return 'OCR 选区需要重新定位'
  if (source.rect) return '框选区域需要重新定位'
  const text = compact(source.quote)
  if (!text) return '只有页码，缺少原句'
  if (text.length > 8192) return '原句过长，请分段核对'
  if (Array.from(text).length < 4 || !/\p{L}/u.test(text)) return '原句过短或只有数字、符号'
  return ''
}

// Search a stripped copy to count even overlapping or cross-page occurrences.
// Map back to raw UTF-16 offsets, then require the original word boundaries,
// capitalization, punctuation, mathematical notation and numbers to agree.
function locate(text: string, offset: number, length: number, id: string, page: number) {
  let i = 0,
    start = -1
  for (let n = 0; n < text.length; n++) {
    if (/\s/u.test(text[n])) continue
    if (i === offset) start = n
    if (++i === offset + length) return sourceAt(id, page, text, { start, end: n + 1 })
  }
}
function anchored(text: string, source: Source) {
  const { start, end } = source
  if (start !== undefined || end !== undefined) {
    return (
      start !== undefined &&
      end !== undefined &&
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end > start &&
      end <= text.length &&
      quote(text.slice(start, end)) === quote(source.quote)
    )
  }
  const haystack = compact(text),
    needle = compact(source.quote)
  const at = haystack.indexOf(needle)
  if (at < 0 || haystack.indexOf(needle, at + 1) !== -1) return false
  return locate(text, at, needle.length, source.paperId, source.page)?.quote === quote(source.quote)
}

export function matchVersion(data: ReadVersion, source: Source, target: string): Match {
  if (source.paperId !== data.from || target !== data.to || target === source.paperId)
    return { reason: '原件与已核对版本不符' }
  const reason = versionIssue(source)
  if (reason) return { reason }
  const text = data.old.get(source.page)
  if (!text || !anchored(text, source)) return { reason: '旧版原句与记录不符或位置不唯一' }
  const needle = compact(source.quote)
  const first = data.text.indexOf(needle)
  if (first < 0) return { reason: '新版未找到相同原句' }
  if (data.text.indexOf(needle, first + 1) !== -1) return { reason: '新版有多处相同原句' }
  const i = data.ends.findIndex((end) => end > first)
  if (i < 0 || first + needle.length > data.ends[i]) return { reason: '原句在新版中跨页' }
  const raw = data.pages[i]
  const next = locate(raw, first - (data.ends[i - 1] ?? 0), needle.length, target, i + 1)
  if (!next || next.quote !== quote(source.quote)) return { reason: '新版原句的断词有变化' }
  if (
    (/[a-zA-Z0-9_]$/.test(raw.slice(0, next.start)) && /^[a-zA-Z0-9_]/.test(next.quote)) ||
    (/[a-zA-Z0-9_]$/.test(next.quote) && /^[a-zA-Z0-9_]/.test(raw.slice(next.end)))
  )
    return { reason: '新版仅匹配到词语片段' }
  return { candidate: next, reason: '新版全文仅匹配一处' }
}

type DocumentText = { id: string; count: number; read: (page: number) => Promise<string> }
export async function readVersion(
  old: DocumentText,
  required: number[],
  next: DocumentText,
  signal: AbortSignal,
  progress: (n: number) => void,
): Promise<ReadVersion> {
  if (next.count > maxPages || required.length > maxPages)
    throw Error('超过 ' + maxPages + ' 页，无法确认全文唯一')
  const original = new Map<number, string>()
  const pages: string[] = [],
    ends: number[] = [],
    parts: string[] = []
  let size = 0,
    offset = 0,
    count = 0
  async function read(doc: DocumentText, n: number, label: string) {
    signal.throwIfAborted()
    const text = await doc.read(n).catch(() => {
      throw Error(label + '第 ' + n + ' 页读取失败')
    })
    signal.throwIfAborted()
    size += text.length
    if (text.length > pageLimit || size > maxChars) throw Error('超过文字上限，无法确认全文唯一')
    progress(++count)
    if (count % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    return text
  }
  for (const n of required) {
    if (n > 0 && n <= old.count && Number.isSafeInteger(n)) original.set(n, await read(old, n, '旧版'))
  }
  for (let page = 1; page <= next.count; page++) {
    const raw = await read(next, page, '新版')
    const part = compact(raw)
    if (!part) throw Error('新版第 ' + page + ' 页没有可选文字，无法确认全文唯一')
    pages.push(raw)
    parts.push(part)
    offset += part.length
    ends.push(offset)
  }
  return { from: old.id, to: next.id, old: original, pages, ends, text: parts.join('') }
}
