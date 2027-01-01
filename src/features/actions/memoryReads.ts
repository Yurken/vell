import type { MemoryRange, Project } from '../../shared/model'
import { originRecord, type OriginProject, type ReviewLocator } from '../assistant/memoryOrigin'
import { projectRecords, type ReadParts } from '../assistant/projectRecords'
import { chunk } from '../assistant/projectTools'
import { contentBoundary } from '../search/sections'
import type { Args } from '../mcp/access'
import type { TaskAliases } from './aliases'

type Segment = { offset: number; text: string }

// Keep only the coordinates actually returned by read_project. Convert
// them to raw field offsets now, before changes to unrelated labels or
// parameters can move a result within the rendered record.
function* ranges(raw: string, part: Segment, read: Segment) {
  const from = Math.max(0, read.offset - part.offset)
  const to = Math.min(part.text.length, read.offset + read.text.length - part.offset)
  if (from >= to) return
  if (part.text === raw) {
    yield { start: from, end: to }
    return
  }

  // Screening replaces each sensitive line and normalizes line breaks.
  // A placeholder is never evidence, even if the original repeats it.
  let visible = 0
  for (const line of raw.matchAll(/([^\r\n]*)(\r\n?|\n|$)/g)) {
    if (visible >= to) break
    const newline = part.text.indexOf('\n', visible)
    const end = newline < 0 ? part.text.length : newline + 1
    if (from < end && line[1] === part.text.slice(visible, newline < 0 ? end : newline)) {
      yield {
        start: line.index + Math.max(0, from - visible),
        end: line.index + (end <= to ? line[0].length : to - visible),
      }
    }
    visible = end
  }
}

// Merge overlapping or adjacent reads only within a single source field.
// The save validator additionally requires a unique, uncut quote.
function grant(open: MemoryRange[], range: MemoryRange) {
  for (let i = open.length - 1; i >= 0; i--) {
    const other = open[i]
    if (range.field !== other.field || range.start > other.end || range.end < other.start) continue
    range.start = Math.min(range.start, other.start)
    range.end = Math.max(range.end, other.end)
    open.splice(i, 1)
  }
  open.push(range)
}

function contextStart(text: string, at: number) {
  const left = Math.max(0, at - 160)
  const cut = /[\uDC00-\uDFFF]/.test(text[left]) ? left - 1 : left
  return contentBoundary(text, Math.max(0, cut - 80), cut)
}

// A stored range points into a single raw field. read_project may prepend
// labels and replace entire lines. Resolve only ranges visible in that same
// field, reusing the screened record when several memories point to it.
export function sourceLocator(p: Project, ids: TaskAliases): ReviewLocator {
  type Entry = ReturnType<typeof projectRecords>['entries'][number]
  let entries: Map<string, Entry> | undefined
  const bodies = new Map<string, ReturnType<Entry['read']>>()
  return (record, range) => {
    const id = ids.ref(record.kind, record.id)
    if (!id) return
    let body = bodies.get(id)
    if (!body) {
      entries ??= new Map(projectRecords(p, ids.alias).entries.map((entry) => [entry.id, entry]))
      body = entries.get(id)?.read()
      if (!body) return
      bodies.set(id, body)
    }
    const { field, start, end } = range
    const part = body.parts[field]
    const raw = record.parts[field]
    if (!part || !raw) return
    let at = start
    if (part.text !== raw) {
      const text = raw.slice(start, end).replace(/\r\n?/g, '\n')
      at = part.text.indexOf(text)
      if (at === -1 || part.text.indexOf(text, at + 1) !== -1) return
      const open: MemoryRange[] = []
      for (const span of ranges(raw, part, { text, offset: part.offset + at })) grant(open, { field, ...span })
      if (!open.some((span) => span.start === start && span.end === end)) return
    }
    // read_project can attach the original citation only when the entire
    // PDF excerpt was read. Keep its page label too whenever both fit.
    if (field === 'pdf' && (part.text === raw || part.text === raw.replace(/\r\n?/g, '\n'))) {
      const label = body.text.lastIndexOf('\n', part.offset - 1) + 1
      for (const offset of [label, part.offset]) {
        if (offset + chunk(body.text, offset).text.length >= part.offset + part.text.length)
          return { reviewRange: range, readOffset: offset }
      }
    }
    return { reviewRange: range, readOffset: contextStart(body.text, part.offset + at) }
  }
}

export function memoryReads(ids: TaskAliases) {
  const opened = new Map<string, { version: string; ranges: MemoryRange[] }>()
  return {
    record(p: OriginProject, read: Segment & { kind: 'note' | 'run'; id: string }, parts: ReadParts) {
      const { kind, id } = read
      const record = originRecord(p, { kind, id: ids.resolve(id, [kind]) })
      if (!record?.version) return
      const previous = opened.get(id)
      const open = previous?.version === record.version ? previous.ranges : []
      for (const field of ['result', 'text', 'pdf', 'web'] as const) {
        const part = parts[field]
        const raw = record.parts[field]
        if (!part || !raw) continue
        for (const span of ranges(raw, part, read)) grant(open, { field, ...span })
      }
      opened.set(id, { version: record.version, ranges: open })
    },
    check(p: OriginProject, args: Args) {
      for (const source of Array.isArray(args.sources) ? args.sources : [args]) {
        const id = source.noteId ?? source.runId
        if (typeof id !== 'string') continue
        const kind = source.noteId ? 'note' : 'run'
        const seen = opened.get(id)
        const record = originRecord(p, { kind, id: ids.resolve(id, [kind]) })
        if (!seen || !record || seen.version !== record.version)
          throw Error('请先用 read_project 读取本轮的记忆出处 ' + id + '，目录和搜索片段不能代替原文。')
        const quote = source.sourceQuote?.trim().replace(/\r\n?/g, '\n')
        const read = seen.ranges.some(({ field, start, end }) => {
          if (source.sourceField !== undefined && field !== source.sourceField) return false
          const text = record.parts[field]?.slice(start, end)
          return quote ? text?.replace(/\r\n?/g, '\n').includes(quote) : text?.trim()
        })
        if (!read)
          throw Error(
            '该选段未在本轮读到，请用 read_project 核对 ' + id + ' 对应位置，不要省略出处或摘录重试。',
          )
      }
    },
  }
}
