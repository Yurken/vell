import type { AnnotationLink, Paper, Source } from '../../shared/model'
import { compareMark } from './trace'

type RecordWithSource = { annotation?: AnnotationLink; source?: Source }

function unique<T extends { id: string }>(items: T[]) {
  const records = new Map<string, T | undefined>()
  for (const entry of items) records.set(entry.id, records.has(entry.id) ? undefined : entry)
  return records
}

function forPaper(paper?: Paper) {
  const marks = unique(paper?.annotations ?? [])
  const checks = new Map<string, ReturnType<typeof compareMark>>()
  return (id: string) => {
    const mark = marks.get(id)
    if (!mark || mark.source.paperId !== paper?.id) return
    let check = checks.get(id)
    if (!check) {
      check = compareMark(mark)
      checks.set(id, check)
    }
    return check
  }
}

export function indexTraces(papers: Paper[]) {
  const files = unique(papers)
  const indexes = new Map<string, ReturnType<typeof forPaper>>()
  return (target: RecordWithSource) => {
    const link = target.annotation
    if (!link) return
    let lookup = indexes.get(link.paperId)
    if (!lookup) {
      lookup = forPaper(files.get(link.paperId))
      indexes.set(link.paperId, lookup)
    }
    return lookup(link.id)?.(target) ?? { status: 'missing' as const }
  }
}

// Only mounted, immutable views reuse an index. Review and commit always
// re-read both the target record and the mark without this cache.
const views = new WeakMap<Paper[], ReturnType<typeof indexTraces>>()
export function displayTrace(papers: Paper[], target: RecordWithSource) {
  let lookup = views.get(papers)
  if (!lookup) {
    lookup = indexTraces(papers)
    views.set(papers, lookup)
  }
  return lookup(target)
}
