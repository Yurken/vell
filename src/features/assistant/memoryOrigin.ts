import type { AssistantMemory, MemoryOrigin, MemoryRange, Note, Project, Run } from '../../shared/model'
import { markdownParser } from '../../shared/markdown'
import { analysisRequest, comparisonInputs } from '../experiments/comparisonData'
import { duplicateRunNames } from '../experiments/runNames'
import { baseName, markdownTitle, noteTitle } from '../notes/markdown'
import { notePdfSource } from '../notes/pdfSource'
import { identifierRows, identifiers, normalizeIdentifiers, splitsIdentifier } from '../search/identifiers'
import { measurementAt } from '../search/measurements'
import type { Hit } from '../workspace/find'
import { findQuote, quoteKey, version } from './memoryQuoteKey'

export type OriginProject = Pick<Project, 'notes' | 'runs'> & Partial<Pick<Project, 'papers'>>
type SourceInput = {
  noteId?: string
  runId?: string
  sourceQuote?: string
  sourceField?: MemoryRange['field']
}
export const sourceFieldNames = { text: '笔记正文', pdf: 'PDF 摘录', web: '网页摘录', result: '实测结果' }
export type OriginInput = SourceInput & { sources?: SourceInput[]; unlinkSource?: boolean }
type Target = Pick<MemoryOrigin, 'kind' | 'id'>
export type OriginRecord = Target & {
  title: string
  identifierTitle: string
  text: string
  hit: Hit
  version: string
  parts: Partial<Record<MemoryRange['field'], string>>
}
export type OriginAlias = (kind: 'memory' | 'note' | 'run' | 'paper', id: string) => string | undefined
export const maxSourceQuote = 800
export const maxMemorySources = 8

// Textareas and some providers normalize imported CRLF to LF. Map a match
// back to original UTF-16 offsets so the saved range always slices the file.
function rawOffset(text: string, position: number) {
  let offset = position
  for (let i = text.indexOf('\r\n'); i >= 0 && i < offset; i = text.indexOf('\r\n', i + 2)) offset++
  return offset
}

// Ranges belong to a particular version and field. Do not persist a second
// copy of the passage, or let a quote span different sources or result labels.
function locate(record: OriginRecord, value: string, selected?: MemoryRange['field']): MemoryRange {
  const quote = value.trim().replace(/\r\n?/g, '\n')
  if (!quote || quote.length > maxSourceQuote || /[\uD800-\uDFFF]/u.test(quote))
    throw Error('请选择 1 至 800 个字符的连续原文。')
  let range: MemoryRange | undefined
  for (const field of Object.keys(record.parts) as MemoryRange['field'][]) {
    if (selected !== undefined && field !== selected) continue
    const raw = record.parts[field]
    if (!raw) continue
    const text = raw.replace(/\r\n?/g, '\n')
    const at = text.indexOf(quote)
    if (at === -1) continue
    if (range) throw Error('原文在多个位置出现，请用 sourceField 指定笔记正文、PDF 或网页摘录。')
    if (text.indexOf(quote, at + 1) !== -1) throw Error('原文出现多次，请多选几个字以便定位。')
    const start = rawOffset(raw, at)
    const end = rawOffset(raw, at + quote.length)
    if (end - start > maxSourceQuote) throw Error('选段含换行后超过 800 个字符，请缩短。')
    range = { field, start, end }
  }
  if (!range)
    throw Error(
      record.kind === 'run'
        ? '请逐字摘录实验的实测结果，不能引用预期值、报告值或日志。'
        : '在笔记正文或摘录中找不到这段原文，请重新核对。',
    )
  // Check uniqueness first. A partial occurrence must never redirect the
  // selection to another (possibly unread) occurrence in the same source.
  const issue = rangeIssue(record, range)
  if (issue) throw Error(issue)
  return range
}

function rangeIssue(record: OriginRecord, { field, start, end }: MemoryRange) {
  const text = record.parts[field]!
  if (splitsIdentifier(text, start) || splitsIdentifier(text, end)) return '请选取完整的编号，包括前缀和后缀。'
  if (measurementAt(text, start) || measurementAt(text, end))
    return field === 'result' ? '请选取完整的实测数值。' : '请选取完整的数值。'
  // A short quote can omit the row label and accidentally inherit a different
  // experiment from the document title. Require an explicit selection instead
  // of ever adding adjacent private text or identifiers to the recall index.
  if (!start || !record.identifierTitle || !/[\d０-９]/.test(text.slice(start, end))) return
  const prefix = text.slice(Math.max(0, start - 80), start).split(/[\r\n;；。！？]/).at(-1)!
  if (!/[\d０-９]/.test(prefix)) return
  const visible = (s: string) => identifiers(normalizeIdentifiers(field === 'text' ? visibleIdText(s) : s))
  const row = visible(prefix)
  if (!row.size) return
  const selected = visible(text.slice(start, end))
  const title = record.kind === 'note' ? visibleIdText(record.identifierTitle) : record.identifierTitle
  for (const [family, ids] of identifiers(normalizeIdentifiers(title))) {
    const local = row.get(family)
    if (local && !selected.has(family) && [...local].some((id) => !ids.has(id)))
      return '选段前的编号与标题不一致，请连同本行编号一起选取。'
  }
}

function excerpt(record: OriginRecord, range: MemoryRange) {
  const text = record.parts[range.field]
  const { start, end } = range
  if (
    typeof text !== 'string' ||
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length ||
    end - start > maxSourceQuote ||
    rangeIssue(record, range)
  )
    return
  const quote = text.slice(start, end)
  return quote.trim() && !/[\uD800-\uDFFF]/u.test(quote) ? quote : undefined
}

// Let the person approving a short selection check nearby qualifiers and
// negations. Never include surrounding text in the receipt or automatic recall.
export function quoteParts(record: OriginRecord, range: MemoryRange, adjacentLines = false) {
  const raw = record.parts[range.field]
  if (!raw) return
  const { start, end } = range
  // A partial number at the edge can change the apparent sign or unit.
  // Trim it rather than widening the preview beyond the context limit.
  const left = Math.max(0, start - 80)
  const right = Math.min(raw.length, end + 80)
  const before = raw.slice(measurementAt(raw, left)?.end ?? left, start).replace(/^[\uDC00-\uDFFF]/, '')
  const after = raw.slice(end, measurementAt(raw, right)?.start ?? right).replace(/[\uD800-\uDBFF]$/, '')
  const linesBefore = before.split(/\r\n?|\n/)
  const linesAfter = after.split(/\r\n?|\n/)
  // A heading can invalidate an unchanged quote. Include the nearest line
  // on each side without burying the selection under unrelated paragraphs.
  const prefix = adjacentLines
    ? [...linesBefore.slice(0, -1).filter((line) => line.trim()).slice(-1), linesBefore.at(-1)!].join('\n')
    : linesBefore.at(-1)!
  const suffix = adjacentLines
    ? [linesAfter[0], ...linesAfter.slice(1).filter((line) => line.trim()).slice(0, 1)].join('\n')
    : linesAfter[0]
  return { prefix, quote: raw.slice(start, end), suffix }
}

export function quoteContext(record: OriginRecord, range: MemoryRange, adjacentLines = false) {
  const parts = quoteParts(record, range, adjacentLines)
  if (!parts || (!parts.prefix.trim() && !parts.suffix.trim())) return
  return parts.prefix + parts.quote + parts.suffix
}

// Several memories can point to one long note. Retain only the last comparison
// for that note's lifetime and recheck actual values, including in-place edits.
const noteVersions = new WeakMap<Note, { text: string; title: string; anchor: string; stamp: string }>()
const runVersions = new WeakMap<
  Run,
  { inputs: ReturnType<typeof comparisonInputs>; text: string; stamp: string }
>()

function runContent(run: Run) {
  const inputs = [run.name, run.created, ...comparisonInputs(run)]
  const previous = runVersions.get(run)
  if (previous && inputs.every((value, i) => value === previous.inputs[i])) return previous
  const { text, runId } = analysisRequest([run]).materials[0]
  // Only measured runs have a runId. Raw whitespace matters to saved offsets.
  const stamp = runId ? version([run.name, String(run.created), text, run.result]) : ''
  const current = { inputs, text, stamp }
  runVersions.set(run, current)
  return current
}

export function originRecord(p: OriginProject, { kind, id }: Target): OriginRecord | undefined {
  if (kind === 'note') {
    const note = p.notes.find((n) => n.id === id)
    if (!note) return
    const title = noteTitle(note)
    const { source, web } = note
    const rect = source?.rect
    // Project files may reorder JSON keys when the desktop index is rebuilt.
    const anchor = JSON.stringify([
      source?.paperId,
      source?.page,
      source?.quote,
      source?.start,
      source?.end,
      source?.textRegion,
      rect?.x,
      rect?.y,
      rect?.w,
      rect?.h,
      web?.title,
      web?.url,
      web?.doi,
      web?.quote,
      web?.authors,
      web?.year,
      web?.accessed,
      ...(note.premises ?? []).map(({ source: s, scope }) => [s.paperId, s.page, s.quote, s.start, s.end, scope]),
    ])
    const previous = noteVersions.get(note)
    const text = note.text
    let stamp: string
    if (previous && previous.text === text && previous.title === title && previous.anchor === anchor) {
      stamp = previous.stamp
    } else {
      stamp = text.trim() || source?.quote?.trim() || web?.quote?.trim() ? version([title, text, anchor]) : ''
      noteVersions.set(note, { text, title, anchor, stamp })
    }
    return {
      kind,
      id,
      title,
      // Exclude noteTitle's fallback to the first line or PDF excerpt.
      get identifierTitle() {
        return note.title?.trim() || markdownTitle(text).title || baseName(note.fileName)
      },
      parts: { text, pdf: source?.quote, web: web?.quote },
      get text() {
        return [text, source?.quote, web?.quote].filter(Boolean).join('\n')
      },
      hit: { title, tab: 'notes', noteId: id, category: '笔记' },
      version: stamp,
    }
  }
  const run = p.runs.find((r) => r.id === id)
  if (!run) return
  const title = duplicateRunNames(p.runs).get(id) ?? run.name
  const { text, stamp } = runContent(run)
  return {
    kind,
    id,
    title,
    identifierTitle: run.name,
    text,
    parts: { result: run.result },
    hit: { title, tab: 'experiments', runId: id, category: '实验' },
    // Ignore private logs, attachment paths and the display order of same-name runs.
    version: stamp,
  }
}

export function originState(p: OriginProject, origin: MemoryOrigin) {
  const record = originRecord(p, origin)
  const current = !!record?.version && record.version === origin.version
  const raw = current && origin.range ? excerpt(record, origin.range) : undefined
  const quote = raw && (origin.quoteKey === undefined || origin.quoteKey === quoteKey(raw)) ? raw : undefined
  const valid = origin.range ? !!quote : origin.quoteKey === undefined
  const status = !record ? 'missing' : current && valid ? 'current' : 'changed'
  const pdf = quote && origin.range?.field === 'pdf' ? notePdfSource(p, origin.id)?.source : undefined
  return { record, status, quote, pdf } as const
}

// A matching passage might now sit under a different heading or negation.
// Offer it only for review. Never call this when building automatic context.
export function reviewSelection(record: OriginRecord, origin: MemoryOrigin) {
  if (
    !origin.range ||
    !origin.quoteKey ||
    !record.version ||
    record.version === origin.version ||
    record.id !== origin.id ||
    record.kind !== origin.kind
  )
    return
  const { field, start, end } = origin.range
  const raw = record.parts[field]
  if (typeof raw !== 'string' || end - start > maxSourceQuote) return
  const found = findQuote(raw, origin.quoteKey, end - start)
  if (!found || found.trim() !== found) return
  try {
    // A proposed reattachment is not a fresh, explicit field selection.
    // Require the user to choose again if another field now repeats it.
    const range = locate(record, found)
    if (range.field !== field) return
    const quote = raw.slice(range.start, range.end)
    return { quote, origin: { ...origin, version: record.version, range } }
  } catch {
    // A duplicate, changed numeric suffix or conflicting row requires reselection.
    return
  }
}

export function memoryOrigins(m?: AssistantMemory): MemoryOrigin[] {
  return m?.origin ? [m.origin, ...(m.additionalOrigins ?? [])] : []
}

type Ids = ReturnType<typeof identifiers>

// Link destinations and hidden reference labels are not experiment names.
// Parse just the title or approved excerpt, preserving literal text inside code.
function visibleIdText(text: string) {
  if (!text.includes('[')) return text
  let visible = ''
  let start = 0
  markdownParser.parse(text).iterate({
    enter({ name, from, to, node }) {
      if (name === 'URL' && !['Link', 'Image'].includes(node.parent?.name ?? '')) return
      if (!['URL', 'LinkTitle', 'LinkLabel', 'LinkReference'].includes(name)) return
      visible += text.slice(start, from) + ' '
      start = to
      return false
    },
  })
  return visible + text.slice(start)
}

// Only veto conflicting IDs. Never use the rest of a note, a run's log,
// or the display-only suffixes used to distinguish equally named runs.
function identifiersBySource(p: OriginProject, memory: AssistantMemory) {
  const rows: Ids[] = []
  for (const origin of memoryOrigins(memory)) {
    const { record, status, quote } = originState(p, origin)
    if (status !== 'current' || !record) continue
    // A selected passage takes precedence for its own family only, within
    // this source. A second source may legitimately describe another run.
    const text = quote && origin.range?.field === 'text' ? visibleIdText(quote) : quote ?? ''
    const title = record.kind === 'note' ? visibleIdText(record.identifierTitle) : record.identifierTitle
    const normalized = normalizeIdentifiers(text)
    const local = identifiers(normalized)
    const lines = identifierRows(normalized, local)
    for (const [family, values] of identifiers(normalizeIdentifiers(title))) {
      if (local.has(family)) continue
      for (const line of lines) line.set(family, values)
    }
    rows.push(...lines)
  }
  return rows
}

export function originIdentifiers(p: OriginProject, memory: AssistantMemory) {
  const combined: Ids = new Map()
  for (const local of identifiersBySource(p, memory)) {
    for (const [family, values] of local) {
      const present = combined.get(family)
      if (!present) combined.set(family, new Set(values))
      else for (const value of values) present.add(value)
    }
  }
  return combined
}

export function conflictsWithOrigins(p: OriginProject, memory: AssistantMemory, requested: Ids, body: Ids) {
  const rows = requested.size === 1 ? [originIdentifiers(p, memory)] : identifiersBySource(p, memory)
  // One bit per row. An approved excerpt can contain more than 32 runs.
  // Families present on the same rows must match at least one together.
  const groups = new Map<bigint, bigint>()
  for (const [family, query] of requested) {
    const explicit = body.get(family)
    let known = 0n
    let support = 0n
    rows.forEach((row, i) => {
      const ids = row.get(family)
      if (!ids) return
      const bit = 1n << BigInt(i)
      known |= bit
      if ([...ids].some((id) => query.has(id) && (!explicit || explicit.has(id)))) support |= bit
    })
    if (!known) continue
    if (!support) {
      // An explicit ID in the memory takes precedence over its sources.
      if (!explicit) return true
      continue
    }
    const compatible = (groups.get(known) ?? known) & support
    if (!compatible) return true
    groups.set(known, compatible)
  }
  // A separate record can supplement a family it doesn't mention. If
  // every supporting record names that family, exclude inconsistent rows.
  for (const [known, support] of groups) {
    let compatible = support
    for (const [other, matches] of groups) {
      if (!(matches & ~known)) compatible &= ~(other & ~matches)
    }
    if (!compatible) return true
  }
  return false
}

export function needsReview(p: OriginProject, m: AssistantMemory) {
  return memoryOrigins(m).some((origin) => originState(p, origin).status !== 'current')
}

export type ReviewLocator = (
  record: OriginRecord,
  range: MemoryRange,
) => { reviewRange: MemoryRange; readOffset?: number } | undefined

type SourceFields = {
  sourceStatus: ReturnType<typeof originState>['status']
  noteId?: string
  runId?: string
  paperId?: string
  page?: number
  sourceRange?: MemoryRange
  reviewRange?: MemoryRange
  readOffset?: number
}

// Automatic recall and material reads receive only the user's memory text.
// Private management tools can follow a live record via their own scoped ID.
export type OriginLookup = { locate?: ReviewLocator; reviewOnly: boolean }

function sourceFields(p: OriginProject, origin: MemoryOrigin, alias?: OriginAlias, lookup?: OriginLookup): SourceFields {
  const { status, record, pdf } = originState(p, origin)
  if (!record) return { sourceStatus: status }
  const id = alias ? alias(record.kind, record.id) : record.id
  const paperId = pdf && (alias ? alias('paper', pdf.paperId) : pdf.paperId)
  const range = origin.range
  const candidate = lookup?.reviewOnly && status === 'changed' && reviewSelection(record, origin)
  const locate = lookup?.locate
  const readOffset = status === 'current' && range ? locate?.(record, range)?.readOffset : undefined
  return {
    sourceStatus: status,
    ...(candidate && (locate ? locate(record, candidate.origin.range) : { reviewRange: candidate.origin.range })),
    ...(readOffset !== undefined && { readOffset }),
    ...(record.kind === 'note' ? { noteId: id } : { runId: id }),
    ...(pdf && paperId && { paperId, page: pdf.page }),
    ...(status === 'current' &&
      range && {
        sourceRange: { field: range.field, start: range.start, end: range.end },
      }),
  }
}

export function originFields(
  p: OriginProject,
  m: AssistantMemory,
  alias?: OriginAlias,
  lookup?: OriginLookup,
): Partial<SourceFields> & { sources?: SourceFields[] } {
  if (!m.origin) return {}
  if (!m.additionalOrigins?.length) return sourceFields(p, m.origin, alias, lookup)
  const sources = memoryOrigins(m).map((origin) => sourceFields(p, origin, alias, lookup))
  const statuses = sources.map((s) => s.sourceStatus)
  const sourceStatus = statuses.includes('missing')
    ? 'missing'
    : statuses.includes('changed')
      ? 'changed'
      : 'current'
  return { sourceStatus, sources }
}

export function requestedOrigin(p: OriginProject, input: OriginInput, previous?: MemoryOrigin) {
  const { noteId, runId, unlinkSource, sourceQuote, sourceField } = input
  if (sourceField !== undefined && sourceQuote === undefined) throw Error('请同时提供选段原文。')
  if (sourceQuote !== undefined && (unlinkSource || (noteId === undefined && runId === undefined)))
    throw Error('请同时指定摘录原文所属的笔记或实验。')
  if (noteId !== undefined && runId !== undefined)
    throw Error('每项出处只能指定一份笔记或实验，多份请使用 sources。')
  if (unlinkSource) {
    if (noteId !== undefined || runId !== undefined || !previous) throw Error('请单独解除已有的出处关联。')
    return
  }
  const id = noteId ?? runId
  if (id === undefined) return previous
  const kind: MemoryOrigin['kind'] = noteId !== undefined ? 'note' : 'run'
  const record = originRecord(p, { kind, id })
  if (!record || !id.trim() || id.length > 256) throw Error('找不到当前项目中的记忆出处。')
  if (!record.version) throw Error('请选择有正文的笔记或含实测结果的实验。')
  const origin: MemoryOrigin = { kind, id, version: record.version }
  if (sourceQuote !== undefined) {
    origin.range = locate(record, sourceQuote, sourceField)
    origin.quoteKey = quoteKey(sourceQuote.trim())
  }
  return origin
}

export function sameOrigin(a?: MemoryOrigin, b?: MemoryOrigin) {
  return (
    a?.id === b?.id &&
    a?.kind === b?.kind &&
    a?.version === b?.version &&
    a?.quoteKey === b?.quoteKey &&
    a?.range?.field === b?.range?.field &&
    a?.range?.start === b?.range?.start &&
    a?.range?.end === b?.range?.end
  )
}

export function sameOrigins(a: MemoryOrigin[], b: MemoryOrigin[]) {
  return a.length === b.length && a.every((origin, i) => sameOrigin(origin, b[i]))
}

export function distinctOrigins(origins: Target[]) {
  return new Set(origins.map((o) => o.kind + ':' + o.id)).size === origins.length
}

// Replacing a group is atomic. Omitting source arguments preserves every reference,
// including the previous version of any source still awaiting review.
export function requestedOrigins(p: OriginProject, input: OriginInput, previous: MemoryOrigin[] = []) {
  const { sources, noteId, runId, sourceQuote, sourceField, unlinkSource } = input
  const single = noteId !== undefined || runId !== undefined || sourceQuote !== undefined || sourceField !== undefined
  if (sources === undefined) {
    if (!single && !unlinkSource) return previous
    if (single && previous.length > 1) throw Error('修改多份出处时，请用 sources 列出核对后的完整清单。')
    const origin = requestedOrigin(p, input, previous[0])
    return origin ? [origin] : []
  }
  if (single || unlinkSource) throw Error('请单独使用 sources 指定全部出处。')
  if (!Array.isArray(sources) || !sources.length || sources.length > maxMemorySources)
    throw Error('请选择 1 至 ' + maxMemorySources + ' 份出处。')
  const origins = sources.map((source) => {
    const origin = requestedOrigin(p, source)
    if (!origin) throw Error('每项出处都要指定笔记或实验。')
    return origin
  })
  if (!distinctOrigins(origins)) throw Error('同一份记录只能关联一次。')
  return origins
}
