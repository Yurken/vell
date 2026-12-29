import type { Draft, Paper, Project, Reference, Source, Workspace } from '../../shared/model'
import { blockSources } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { copyBib } from './bibMetadata'

export type Locator = Pick<Source, 'paperId' | 'page'>
export type OriginalRequest = { source: Locator; reference?: Reference; title?: string; order?: number }
export type LocalOriginal = { size: number; projectId: string }
export type MatchedFile = { id: string; size: number; name?: string }

export function canSupply(project: Project, id: string) {
  return (
    /^[a-f0-9]{64}$/.test(id) &&
    !project.papers.some((p) => p.id === id) &&
    !project.removedPapers?.some((r) => r.paper.id === id)
  )
}

function projectIds(project: Project) {
  return new Set([
    ...project.papers.map((p) => p.id),
    ...(project.removedPapers ?? []).map((r) => r.paper.id),
  ])
}

// A title, DOI or citation key cannot identify a particular file or page layout.
export function missingOriginals(project: Project, draft: Draft): OriginalRequest[] {
  const skip = projectIds(project)
  const frozen = new Map(draft.frozenPapers?.map((ref) => [ref.id, ref]))
  const missing: OriginalRequest[] = []
  for (const block of draft.blocks)
    for (const { paperId, page } of blockSources(block)) {
      if (skip.has(paperId) || !/^[a-f0-9]{64}$/.test(paperId)) continue
      skip.add(paperId)
      missing.push({ source: { paperId, page }, reference: frozen.get(paperId) })
    }
  return missing
}

export function availableOriginals(w: Workspace, projectId: string, rows: OriginalRequest[]) {
  const found = new Map<string, LocalOriginal>()
  const wanted = new Set(rows.map((r) => r.source.paperId))
  if (w.active !== projectId || !wanted.size) return found
  for (const p of w.projects) {
    if (p.id === projectId) continue
    for (const { id, size } of p.papers) {
      if (!wanted.delete(id)) continue
      found.set(id, { size, projectId: p.id })
      if (!wanted.size) return found
    }
  }
  return found
}

// Only the bytes are shared. Project-specific tags, annotations, reading state,
// and even private filenames stay in the project that already had the file.
function fromCitation({ source, reference, title }: OriginalRequest, file: MatchedFile): Paper {
  const id = source.paperId
  const ref = reference?.id === id ? reference : undefined
  const paper = createPaper(id, file.name || 'reference-' + id.slice(0, 10) + '.pdf', file.size)
  paper.title = ref?.title || title || paper.title
  if (ref) {
    const { authors, year, doi, venue, bibKey } = ref
    Object.assign(paper, { authors, year, doi, venue, bibKey, bib: copyBib(ref.bib) })
  }
  return paper
}

export type Supply = { row: OriginalRequest; file: MatchedFile; donorId?: string }
export function canAttach(w: Workspace, projectId: string, items: Supply[]) {
  if (!items.length || w.active !== projectId) return false
  const project = w.projects.find((p) => p.id === projectId)
  if (!project) return false
  const supplied = projectIds(project)
  const donors = new Map<string, Map<string, number>>()
  for (const { row, file, donorId } of items) {
    const id = row.source.paperId
    if (
      file.id !== id ||
      supplied.has(id) ||
      !/^[a-f0-9]{64}$/.test(id) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 1
    )
      return false
    supplied.add(id)
    if (!donorId) continue
    if (donorId === projectId) return false
    if (!donors.has(donorId))
      donors.set(
        donorId,
        new Map(w.projects.find((p) => p.id === donorId)?.papers.map((f) => [f.id, f.size])),
      )
    if (donors.get(donorId)?.get(id) !== file.size) return false
  }
  return true
}

export function attachOriginals(project: Project, items: Supply[]) {
  project.papers.unshift(...items.map(({ row, file }) => fromCitation(row, file)))
}
