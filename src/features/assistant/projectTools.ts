import type { Project, Source } from '../../shared/model'
import { findMatches } from '../reader/shared'
import type { TaskAliases } from '../actions/aliases'
import type { HybridAccess } from '../search/toolHybrid'
import { automaticQuery, keywordFallback, questionPageSize } from '../search/autoSearch'
import { overlapPage } from '../search/overlap'
import { keywordSearch } from '../search/keywordSearch'
import { identifyPage, literalIdentifierHint } from '../search/identifiers'
import { literalPattern } from '../search/annotationSearch'
import { contentBoundary } from '../search/sections'
import { kinds, projectRecords, screened, type ReadParts, type RecordAlias } from './projectRecords'

type ToolReply = { result: unknown; label: string; sources?: Source[] }
type Entry = ReturnType<typeof projectRecords>['entries'][number]

const parameters = {
  list_project: ['kind'],
  search_project: ['kind', 'query', 'mode', 'limit'],
  read_project: ['id'],
  search_paper: ['id', 'query'],
  read_paper: ['id', 'page'],
}

export function checkArgs(name: string, args: Record<string, unknown>) {
  if (!Object.hasOwn(parameters, name)) throw Error('没有该项目工具。')
  const keys = parameters[name as keyof typeof parameters]
  const { query, id, kind, page, offset = 0, mode = 'auto', limit = 12 } = args
  // Describe the accepted fields without echoing untrusted keys or values.
  if (Object.keys(args).some((key) => key !== 'offset' && !keys.includes(key)))
    throw Error('该工具只接受 ' + [...keys, 'offset'].join('、') + '。')
  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0)
    throw Error('起始位置 offset 必须是非负整数，续查请传上次返回的 nextOffset。')
  if (mode !== 'auto' && mode !== 'exact' && mode !== 'keywords' && mode !== 'hybrid')
    throw Error('检索方式 mode 仅支持 auto、exact、keywords 或 hybrid。')
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > 12)
    throw Error('每页条数 limit 必须是 1 到 12 的整数，省略可使用默认值。')
  if (keys.includes('page') && (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1))
    throw Error('文献页码 page 必须是从 1 开始的整数。')
  if (keys.includes('id') && (typeof id !== 'string' || !id || id.length > 64))
    throw Error('请用 list_project 或 search_project 返回的本轮记录编号作为 id。')
  if (keys.includes('query') && (typeof query !== 'string' || !query.trim() || query.length > 256))
    throw Error('检索词 query 不能为空，最多 256 个字符。')
  if (kind !== undefined && kind !== 'all' && (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)))
    throw Error('资料类型 kind 请用 note、run、paper 等工具声明的单个值，省略则查全部授权资料。')
  const text = typeof query === 'string' ? query.trim() : ''
  const auto = name === 'search_project' && mode === 'auto'
  const resolved = auto ? automaticQuery(text, kind) : { query: text, mode }
  return {
    offset,
    kind,
    id,
    auto,
    ...resolved,
    limit: auto && resolved.mode === 'hybrid' && args.limit === undefined ? questionPageSize : limit,
    page: Number(page),
  }
}

export function needsHybridAccess(name: string, args: Record<string, unknown>) {
  return name === 'search_project' && checkArgs(name, args).mode === 'hybrid'
}

function position(text: string, offset: number) {
  return offset > 0 && offset < text.length && /[\uDC00-\uDFFF]/.test(text[offset]) ? offset - 1 : offset
}

function short(value: string, limit = 120) {
  const title = value.slice(0, contentBoundary(value, 0, position(value, limit))).replace(/\s+/gu, ' ').trim()
  return value.length > limit ? title + '…' : title
}

// Even six-byte JSON escapes fit under the 48 KiB IPC budget.
export function chunk(text: string, offset: number) {
  if (offset > text.length || position(text, offset) !== offset) throw Error('无效的文字偏移量。')
  const end = contentBoundary(text, offset, position(text, Math.min(text.length, offset + 7000)))
  return { text: text.slice(offset, end), offset, nextOffset: end < text.length ? end : null }
}

export function snippet(text: string, start: number, end: number) {
  const left = position(text, Math.max(0, start - 64))
  const offset = contentBoundary(text, Math.max(0, left - 56), left)
  const limit = contentBoundary(text, end, position(text, Math.min(end + 96, offset + 420)))
  return { offset, snippet: text.slice(offset, limit) }
}

function header({ id, kind, title }: Entry) {
  return { id, kind, title: short(title) }
}

function* searchable(rows: Entry[]) {
  for (const row of rows) {
    const text = row.body()
    // An untitled note's first line can be its entire body. Don't let that
    // duplicate give the first chunk the score of a later passage.
    const title = text.startsWith(row.title) ? '' : row.title
    // A separately stored title can still disambiguate later passages even
    // if the author repeated it on line one. Never inherit an arbitrary line.
    yield { record: header(row), title, text, identifierTitle: row.explicitNoteTitle ? row.title : title }
  }
}

type HybridGrant = HybridAccess & { ids: TaskAliases }

function rankedPage<T extends { title: string; snippet: string; identifierTitle?: string }>(query: string, rows: T[]) {
  const { items, ...coverage } = identifyPage(query, rows)
  return { ...coverage, ...overlapPage(query, items) }
}

async function hybridTool(
  args: ReturnType<typeof checkArgs>,
  entries: Entry[],
  access: HybridGrant,
): Promise<ToolReply> {
  const { hybridSearch } = await import('../search/toolHybrid')
  const { searchable } = await import('../search/toolRecords')
  const { kind, query, offset, limit } = args
  if (kind === 'plot' || kind === 'venue' || kind === 'code') throw Error('该类资料请使用关键词检索。')
  const byId = new Map(entries.map((entry) => [entry.id, entry]))
  function* allowed() {
    for (const { record, field, ...row } of searchable([access.project], true)) {
      const id = access.ids.ref(record.kind, record.localId)
      const entry = id && byId.get(id)
      if (!entry) continue
      // Resolve once per field, including failures. Many overlapping chunks
      // of a duplicated file can otherwise re-render the entire draft each.
      const resolve = () => {
        if (!row.text) return { start: 0, normalize: false }
        if (field) {
          const part = entry.read().parts[field]
          if (!part) return
          const normalize = part.text !== row.text
          if (normalize && part.text !== row.text.replace(/\r\n?/g, '\n')) return
          return { start: part.offset, normalize }
        }
        // For other projections only a unique, complete field can supply
        // an anchor. A repeated substring alone gives no reliable offset.
        const body = entry.body()
        const start = body.indexOf(row.text)
        if (start >= 0 && body.indexOf(row.text, start + 1) < 0) return { start, normalize: false }
      }
      let anchor: ReturnType<typeof resolve> | null
      const locate = (offset: number, snippet: string) => {
        if (anchor === undefined) anchor = resolve() ?? null
        if (!anchor) return
        if (!anchor.normalize) return { offset: anchor.start + offset, snippet }
        const start = row.text.slice(0, offset).replace(/\r\n?/g, '\n').length
        return { offset: anchor.start + start, snippet: snippet.replace(/\r\n?/g, '\n') }
      }
      yield { record: entry, ...row, locate }
    }
  }
  const scope = kind && kind !== 'all' ? kinds[kind as keyof typeof kinds] : undefined
  const response = await hybridSearch(query, allowed(), { ...access, scope })
  access.guard()
  if (!('matches' in response))
    return {
      result: response,
      label: response.status === 'cancelled' ? '已取消 · 混合检索' : '混合检索暂不可用',
    }
  const { matches, ...status } = response
  if (entries.some((entry) => entry.kind === 'run'))
    status.message += ' 本次实验检索只覆盖名称、结果和解释。要查参数或日志，请用 search_project 的 mode=keywords。'
  const found = matches.map(({ record, ...hit }) => ({ ...header(record), ...hit }))
  const items = found.slice(offset, offset + limit)
  const next = offset + items.length
  return {
    result: { ...status, ...rankedPage(query, items), total: found.length, nextOffset: next < found.length ? next : null },
    label: (status.mode === 'hybrid' ? '混合检索' : '已改用关键词检索') + ' · ' + items.length + ' 条候选',
  }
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
    if (!excerpt.text) throw Error('请从头读取或使用上次返回的 nextOffset。')
    return {
      result: { ...header(entry), ...excerpt },
      label: '读取文献 · ' + short(entry.title, 48) + ' · 第 ' + page + ' 页',
      sources: excerpt.text.trim() ? [{ paperId: paper.id, page, quote: '' }] : undefined,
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
  let nextOffset: number | null = null
  for (let i = offset; i < pages.length; i++) {
    if (i > offset && (i - offset) % 20 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    signal.throwIfAborted()
    const text = screened(pages[i])
    const match = findMatches(text, query, 1)[0]
    if (!match) continue
    items.push({ page: i + 1, ...snippet(text, match.start, match.end) })
    if (items.length === 8) {
      if (i + 1 < pages.length) nextOffset = i + 1
      break
    }
  }
  return {
    // Only read_paper can add a page to the answer or subsequent conversation.
    result: { ...info, items, nextOffset, candidateOnly: true },
    label: '检索文献 · ' + short(entry.title, 48) + ' · ' + items.length + ' 页',
  }
}

export async function projectTool(
  project: Project,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
  alias?: RecordAlias,
  access?: HybridGrant | Pick<HybridGrant, 'guard'>,
  onRead?: (row: { kind: 'note' | 'run'; id: string; offset: number; text: string }, parts: ReadParts) => void,
): Promise<ToolReply> {
  function check() {
    signal.throwIfAborted()
    access?.guard()
  }
  check()
  const checked = checkArgs(name, args)
  const { kind, id, query, page, offset, mode, limit, auto } = checked
  const { entries, counts, place } = projectRecords(project, alias)
  if (id) {
    const entry = entries.find((row) => row.id === id)
    if (!entry) throw Error('未找到本轮的项目记录，请先用 list_project 获取编号。')
    if (name !== 'read_project') {
      const index = entries.filter((row) => row.kind === 'paper').indexOf(entry)
      return paperTool(project, index, entry, query, page, offset, signal)
    }
    const { text, parts } = entry.read()
    const segment = chunk(text, offset)
    if (entry.kind === 'note' || entry.kind === 'run')
      onRead?.({ kind: entry.kind, id: entry.id, ...segment }, parts)
    // Each PDF passage must be present, in full and unscreened, in this particular read.
    const sources: Source[] = []
    function include(source: Source | undefined, part: ReadParts['pdf']) {
      if (!source || !segment.text.trim() || !project.papers.some((p) => p.id === source.paperId)) return
      if (
        !source.quote ||
        (part &&
          part.offset >= segment.offset &&
          part.offset + part.text.length <= segment.offset + segment.text.length &&
          (part.text === source.quote || part.text === source.quote.replace(/\r\n?/g, '\n')))
      )
        sources.push(source)
    }
    include(entry.source, parts.pdf)
    entry.extraSources?.forEach((s, i) => include(s, parts[`premise:${i}`]))
    return {
      result: { ...header(entry), ...segment },
      label: '读取' + kinds[entry.kind] + ' · ' + short(entry.title, 48),
      sources: sources.length ? sources : undefined,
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

  if (mode === 'hybrid') {
    if (access && 'project' in access) {
      if (access.project !== project) throw Error('本轮未授权混合检索。')
      const response = await hybridTool(checked, rows, access)
      check()
      const outcome = response.result as { status: string }
      // Cancellation, permission changes and service errors are distinct.
      // Only unavailability before delivery can restart a local search.
      if (!auto || outcome.status !== 'unavailable') return response
    } else if (!auto) throw Error('本轮未授权混合检索。')
  }
  if (mode === 'keywords' || mode === 'hybrid') {
    const matches = await keywordSearch(query, searchable(rows), check)
    check()
    const items = matches
      .slice(offset, offset + limit)
      .map(({ record, ...excerpt }) => ({ ...record, ...excerpt }))
    const next = offset + items.length
    return {
      result: {
        mode: 'keywords',
        ...(auto && (mode === 'hybrid'
          ? { status: 'fallback', message: keywordFallback }
          : { status: 'completed' })),
        candidateOnly: true,
        ...rankedPage(query, items),
        total: matches.length,
        nextOffset: next < matches.length ? next : null,
      },
      label: '关键词检索 · ' + items.length + ' 条候选',
    }
  }

  const pattern = literalPattern(query)
  const items = []
  let nextOffset: number | null = null
  for (let i = offset; i < rows.length; i++) {
    if (i > offset && (i - offset) % 128 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      check()
    }
    const row = rows[i]
    const text = row.body()
    const at = text.search(pattern)
    if (at < 0 && !pattern.test(row.title)) continue
    items.push({ ...header(row), ...snippet(text, Math.max(0, at), Math.max(0, at) + query.length) })
    if (items.length === limit) {
      if (i + 1 < rows.length) nextOffset = i + 1
      break
    }
  }
  return {
    result: {
      ...(auto && { mode: 'exact', status: 'completed' }),
      items, nextOffset, ...(items.length && { candidateOnly: true }), ...literalIdentifierHint(query),
    },
    label: '检索项目资料 · ' + items.length + ' 条',
  }
}
