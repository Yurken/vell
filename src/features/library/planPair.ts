import type { Paper, Project } from '../../shared/model'
import { activePlanTarget, type EvidenceTarget } from '../research/planEvidence'
import { entries, previewRecords, doiKey, titleKey, pairPdf, type Entry } from './records'
import { markRead } from './feedScope'
import { feedOf } from './savedSearches'
import type { Candidate, Citation } from './types'

export type PairRequest = {
  projectId: string
  entry: Candidate
  fresh?: boolean
  target?: EvidenceTarget
  feed?: { query: string; key: string }
}
type FileInfo = { id: string; name: string; size: number }
export function pdfRef(paper: Paper, removed = false) {
  const { id, fileName: name, size, title, doi, year } = paper
  return { id, name, size, title, doi, year, removed }
}
export type PdfRef = ReturnType<typeof pdfRef>
export function availablePdfs(p: Project) {
  return [...p.papers.map((f) => pdfRef(f)), ...(p.removedPapers ?? []).map((row) => pdfRef(row.paper, true))]
}

// An import preview deduplicates against its first match. A reader needs a
// concrete paper ID, so require a choice when multiple entries satisfy it.
export function planMatches(p: Project, item: Citation) {
  const doi = doiKey(item),
    title = titleKey(item)
  const options = entries(p)
  const exact = doi ? options.filter((f) => doiKey(f) === doi) : []
  if (exact.length) return exact
  return options.filter(
    (f) => titleKey(f) === title && (!doi || !doiKey(f)) && (!item.year || !f.year || item.year === f.year),
  )
}
export function entryLabel(entry: Entry) {
  return [entry.authors, entry.year, entry.doi, 'fileName' in entry ? entry.fileName : '仅书目']
    .filter(Boolean)
    .join(' · ')
}

export function commitPair(p: Project, request: PairRequest, file: FileInfo, selected?: PdfRef) {
  const { entry, target, fresh, feed } = request
  if (request.projectId !== p.id) return '项目已切换，请重新选择。'
  if (target && (!activePlanTarget(p, target) || p.view !== 'papers'))
    return '目标计划已变更，请重新查找依据。'
  const options = availablePdfs(p).filter((f) => f.id === file.id)
  if (options.length > 1) return '该文件对应多条记录，请先核对文献库。'
  const known = options[0]
  if (selected) {
    if (selected.id !== file.id || JSON.stringify(known) !== JSON.stringify(selected))
      return '所选全文已变更，请重新选择。'
  } else if (known) return '相同的 PDF 已在项目中，请核对后再关联。'
  const matches = p.candidates?.filter((c) => c.id === entry.id) ?? []
  if (fresh) {
    if (matches.length || previewRecords(p, [entry])[0]?.status !== 'new')
      return '项目中已存在该书目，请重新选择。'
  } else if (matches.length !== 1 || JSON.stringify(matches[0]) !== JSON.stringify(entry)) {
    return '这条书目已变更，请重新选择。'
  }
  // A new discovery should never leave an unconfirmed candidate behind.
  // pairPdf checks DOI conflicts before restoring or changing a paper.
  const original = p.candidates
  if (fresh) p.candidates = [structuredClone(entry), ...(original ?? [])]
  const issue = pairPdf(p, entry.id, file)
  if (issue) {
    if (fresh) {
      if (original) p.candidates = original
      else delete p.candidates
    }
    return issue
  }
  if (feed) {
    const current = feedOf(p, feed.query)
    if (current) {
      markRead(current, [feed.key])
      current.picked = current.picked?.filter((k) => k !== feed.key)
    }
  }
  return ''
}
