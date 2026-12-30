import type { Project, Source } from '../../shared/model'
import { findMatches } from '../reader/shared'
import { annotationPattern } from '../search/annotationSearch'
import { kinds, projectRecords, screened, type RecordAlias } from './projectRecords'

type ToolReply = { result: unknown; label: string; sources?: Source[] }
type Entry = ReturnType<typeof projectRecords>['entries'][number]

const parameters = {
  list_project: ['kind'],
  search_project: ['kind', 'query'],
  read_project: ['id'],
  search_paper: ['id', 'query'],
  read_paper: ['id', 'page'],
}

export function checkArgs(name: string, args: Record<string, unknown>) {
  if (!Object.hasOwn(parameters, name)) throw Error('没有该项目工具。')
  const keys = parameters[name as keyof typeof parameters]
  const { query, id, kind, page, offset = 0 } = args
  if (
    Object.keys(args).some((key) => key !== 'offset' && !keys.includes(key)) ||
    typeof offset !== 'number' ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (keys.includes('page') && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1)) ||
    (keys.includes('id') && (typeof id !== 'string' || !id || id.length > 64)) ||
    (keys.includes('query') && (typeof query !== 'string' || !query.trim() || query.length > 256)) ||
    (kind !== undefined && kind !== 'all' && (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)))
  )
    throw Error('项目工具参数无效。')
  return { offset, kind, id, query: typeof query === 'string' ? query.trim() : '', page: Number(page) }
}

function position(text: string, offset: number) {
  return offset > 0 && offset < text.length && /[\uDC00-\uDFFF]/.test(text[offset]) ? offset - 1 : offset
}

function short(value: string, limit = 120) {
  const title = value.slice(0, position(value, limit)).replace(/\s+/gu, ' ').trim()
  return value.length > limit ? title + '…' : title
}

// Even six-byte JSON escapes fit under the 48 KiB IPC budget.
export function chunk(text: string, offset: number) {
  if (offset > text.length || position(text, offset) !== offset) throw Error('无效的文字偏移量。')
  const end = position(text, Math.min(text.length, offset + 7000))
  return { text: text.slice(offset, end), offset, nextOffset: end < text.length ? end : null }
}

export function snippet(text: string, start: number, end: number) {
  const offset = position(text, Math.max(0, start - 64))
  const limit = position(text, Math.min(end + 96, offset + 420))
  return { offset, snippet: text.slice(offset, limit) }
}

function header({ id, kind, title }: Entry) {
  return { id, kind, title: short(title) }
}

async function paperTool(
  project: Project,
  index: number,
  entry: Entry,
  query: string,
  page: number,
  offset: number,
  signal: AbortSignal,
): Promise<ToolReply> {
  // Never address the global PDF cache with a model-supplied hash.
  const paper = project.papers[index]
  if (entry.kind !== 'paper' || !paper) throw Error('请选择项目中类型为 paper 的文献。')
  if (!query) {
    const { readProjectPage } = await import('./agentPdf')
    const excerpt = await readProjectPage(paper.id, page, offset, signal)
    return {
      result: { ...header(entry), ...excerpt },
      label: '读取文献 · ' + short(entry.title, 48) + ' · 第 ' + page + ' 页',
      sources: [{ paperId: paper.id, page, quote: '' }],
    }
  }
  const { readOriginal } = await import('../search/useFullText')
  signal.throwIfAborted()
  const original = await readOriginal(paper.id, signal).catch(() => undefined)
  signal.throwIfAborted()
  if (!original) throw Error('暂时无法读取这篇项目文献的原文。')
  const { pages } = original
  const info = { ...header(entry), pageCount: pages.length }
  const items = []
  const sources: Source[] = []
  let nextOffset: number | null = null
  for (let i = offset; i < pages.length; i++) {
    if (i > offset && (i - offset) % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    const text = screened(pages[i])
    const match = findMatches(text, query, 1)[0]
    if (!match) continue
    items.push({ page: i + 1, ...snippet(text, match.start, match.end) })
    sources.push({ paperId: paper.id, page: i + 1, quote: '' })
    if (items.length === 8) {
      if (i + 1 < pages.length) nextOffset = i + 1
      break
    }
  }
  return {
    result: { ...info, items, nextOffset },
    label: '检索文献 · ' + short(entry.title, 48) + ' · ' + items.length + ' 页',
    sources,
  }
}

export async function projectTool(
  project: Project,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
  alias?: RecordAlias,
): Promise<ToolReply> {
  signal.throwIfAborted()
  const { kind, id, query, page, offset } = checkArgs(name, args)
  const { entries, counts, place } = projectRecords(project, alias)
  if (id) {
    const entry = entries.find((row) => row.id === id)
    if (!entry) throw Error('未找到本轮的项目记录，请先用 list_project 获取编号。')
    if (name !== 'read_project') {
      const index = entries.filter((row) => row.kind === 'paper').indexOf(entry)
      return paperTool(project, index, entry, query, page, offset, signal)
    }
    const segment = chunk(entry.body(), offset)
    const source = entry.source
    const located =
      source &&
      project.papers.some((p) => p.id === source.paperId) &&
      (!source.quote || segment.text.includes(source.quote))
    return {
      result: { ...header(entry), ...segment },
      label: '读取' + kinds[entry.kind] + ' · ' + short(entry.title, 48),
      sources: located ? [source] : undefined,
    }
  }

  const rows = !kind || kind === 'all' ? entries : entries.filter((row) => row.kind === kind)
  if (name === 'list_project') {
    const items = rows.slice(offset, offset + 32).map(header)
    const next = offset + items.length
    return {
      result: { place, counts, items, nextOffset: next < rows.length ? next : null },
      label: '浏览项目资料 · ' + items.length + ' 条',
    }
  }

  const pattern = annotationPattern(query)
  const items = []
  let nextOffset: number | null = null
  for (let i = offset; i < rows.length; i++) {
    if (i > offset && (i - offset) % 128 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    const row = rows[i]
    const text = row.body()
    const at = text.search(pattern)
    if (at < 0 && !pattern.test(row.title)) continue
    items.push({ ...header(row), ...snippet(text, Math.max(0, at), Math.max(0, at) + query.length) })
    if (items.length === 12) {
      if (i + 1 < rows.length) nextOffset = i + 1
      break
    }
  }
  return {
    result: { items, nextOffset },
    label: '检索项目资料 · ' + items.length + ' 条',
  }
}
