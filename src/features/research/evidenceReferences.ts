import type { Project, Reference, Source } from '../../shared/model'
import { projectNames } from '../workspace/projectNames'
import type { Link } from './shared'
import type { Moment } from './timeline'

// Keep the bibliography local to a single draft or snapshot. Two editions may
// use different titles for the same file, even at exactly the same anchor.
export function frozenReferences(refs?: Reference[]) {
  if (refs?.length) return new Map(refs.filter((f) => !f.url).map((f) => [f.id, f]))
}

export function momentPapers(row: Moment) {
  const ids = new Set(row.sources.map((s) => s.paperId))
  if (row.paperId) ids.add(row.paperId)
  return ids
}

export function evidenceIndex(p: Project, links: Link[], moments: Moment[]) {
  const files = new Map(p.papers.map((f) => [f.id, f.title]))
  const active = new Set(files.keys())
  const entries = new Map(p.papers.map((f) => [f.id, { count: 0, titles: new Set([f.title]) }]))
  for (const { paper } of p.removedPapers ?? []) if (!files.has(paper.id)) files.set(paper.id, paper.title)

  function add(id: string, ref?: Reference) {
    const entry = entries.get(id) ?? { count: 0, titles: new Set<string>() }
    const title = files.get(id)
    if (title) entry.titles.add(title)
    if (ref?.title) entry.titles.add(ref.title)
    entry.count++
    entries.set(id, entry)
  }
  for (const row of links) if (row.source) add(row.source.paperId, row.reference)
  for (const row of moments) for (const id of momentPapers(row)) add(id, row.references?.get(id))
  const rows = Array.from(entries, ([id, { count, titles }]) => {
    const name = [...titles].join(' / ') || '缺少文献'
    const status = active.has(id) ? '' : files.has(id) ? '已移除' : '原文缺失'
    return { id, name, status, count }
  })
  const labels = projectNames(rows)
  return { files, rows: rows.map((row) => ({ ...row, title: labels.get(row.id)! })) }
}

export function citationTitle(source: Source, ref?: Reference, files?: ReadonlyMap<string, string>) {
  return ref?.title || files?.get(source.paperId)
}

export function filterLinks(rows: Link[], files: Map<string, string>, term: string, id?: string) {
  const query = term.trim().toLocaleLowerCase()
  return rows.filter((row) => {
    if (id && row.source?.paperId !== id) return false
    if (!query) return true
    const { source, web } = row
    const title = source && citationTitle(source, row.reference, files)
    return [row.detail, row.label, title, source?.quote, web?.title, web?.url, web?.quote].some((s) =>
      s?.toLocaleLowerCase().includes(query),
    )
  })
}
