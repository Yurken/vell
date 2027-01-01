import { kinds } from '../assistant/projectRecords'
import { snippet } from '../assistant/projectTools'
import type { Project } from '../../shared/model'
import { automaticQuery, keywordFallback, questionPageSize } from '../search/autoSearch'
import { overlapPage } from '../search/overlap'
import { literalPattern } from '../search/annotationSearch'
import { keywordSearch, type Match } from '../search/keywordSearch'
import { identifyPage, literalIdentifierHint } from '../search/identifiers'
import { searchable, type Target } from '../search/toolRecords'
import { hybridSearch, type HybridAccess } from '../search/toolHybrid'
import { page, type Args } from './access'

// Keep all routes in the MCP projection, including the local fallback. In
// particular, an unavailable model must never undo a caller's kind filter.
export async function routedRecords(access: HybridAccess, args: Args) {
  const automatic = args.mode === 'auto'
  const input = String(args.query)
  if (!input.trim() || input.length > 256) throw Error('检索需要 1 到 256 个字符。')
  const kind = args.kind as keyof typeof kinds | undefined
  const { query, mode } = automatic ? automaticQuery(input, kind) : { query: input, mode: 'hybrid' }
  const paging = automatic && mode === 'hybrid' && args.limit === undefined ? { ...args, limit: questionPageSize } : args
  function* rows(split = false) {
    for (const row of searchable([access.project], split)) if (!kind || kind === row.record.kind) yield row
  }
  if (mode === 'exact') {
    const pattern = literalPattern(query)
    const matches = []
    for (const { record, text, title } of rows()) {
      const at = text.search(pattern)
      if (at < 0 && !pattern.test(title)) continue
      const start = Math.max(0, at)
      matches.push({ record, ...snippet(text, start, start + query.length) })
    }
    access.guard()
    return {
      mode, status: 'completed', candidateOnly: true,
      ...results(matches, { ...args, query }, false), ...literalIdentifierHint(query),
    }
  }
  if (mode === 'hybrid') {
    const result = await hybridSearch(query, rows(true), { ...access, scope: kind && kinds[kind] })
    access.guard()
    if ('matches' in result) {
      const { matches, ...status } = result
      return { ...status, ...results(matches, paging) }
    }
    if (!automatic || result.status === 'cancelled') return result
  }
  const matches = await keywordSearch(query, rows(), access.guard)
  access.guard()
  return {
    mode: 'keywords', candidateOnly: true,
    ...(mode === 'hybrid'
      ? { status: 'fallback', message: keywordFallback }
      : { status: 'completed' }),
    ...results(matches, paging),
  }
}

export async function searchRecords(projects: Project[], args: Args, check: () => void) {
  const matches = await keywordSearch(String(args.query), searchable(projects), check)
  check()
  return { mode: 'keywords', candidateOnly: true, ...results(matches, args) }
}

function results(
  matches: (Match<Target> & { match?: string; similarity?: number })[],
  args: Args,
  ranked = true,
) {
  const { items: rows, ...pagination } = page(matches, args)
  const { items, ...coverage } = identifyPage(ranked ? String(args.query) : '', rows)
  const visible = items.map(({ record: { hit, title, anchored }, snippet, offset, match, similarity, identifierMatches }) => {
    // Never translate offsets in redacted text back into the original file.
    const span = anchored ? { offset, length: snippet.length } : { offset: 0, length: 0 }
    return {
      ...hit,
      title: title || snippet,
      snippet,
      ...(identifierMatches && { identifierMatches }),
      ...(match && { match }),
      ...(similarity !== undefined && { similarity }),
      ...(hit.passage && { passage: { ...hit.passage, ...span } }),
      ...(hit.texMatch && { texMatch: { ...hit.texMatch, ...span } }),
    }
  })
  return {
    ...pagination, ...coverage,
    ...(ranked ? overlapPage(String(args.query), visible) : { items: visible }),
  }
}
