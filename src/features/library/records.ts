import { uid, type Paper, type Project } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { restorePaper } from './removal'
import { copyBib } from './bibMetadata'
import {
  batchRows,
  copyCitation,
  datedTitle,
  doiKey,
  indexedMatches,
  sameCitation,
  titleKey,
} from './citationIdentity'
export { citationKey, doiKey, titleKey } from './citationIdentity'
import type { Candidate, Citation, Screening } from './types'
import { tagsOf } from './shared'
import { pairTopicEntry, unfiled } from './topics'

export type Entry = Candidate | Paper
export const hasPdf = (item: Entry): item is Paper => 'fileName' in item
export const accessLabel = (item: Entry | Citation) =>
  'fileName' in item ? '全文' : item.abstract ? '仅摘要' : '仅书目'
export const entries = (project: Pick<Project, 'papers' | 'candidates'>): Entry[] => [
  ...project.papers,
  ...(project.candidates ?? []),
]
export const statusOf = (item: Entry): 'pending' | Screening['status'] => item.screening?.status ?? 'pending'
export const statusLabels = { pending: '待筛选', included: '已纳入', excluded: '已排除' }
type Filter = NonNullable<Project['libraryFilter']>
export const filters: Record<Filter, string> = {
  all: '全部文献',
  full: '有全文',
  abstract: '缺全文',
  ...statusLabels,
}

export function inFilter(item: Entry, filter: Filter = 'all') {
  if (filter === 'all') return true
  if (filter === 'full') return hasPdf(item)
  if (filter === 'abstract') return !hasPdf(item)
  return statusOf(item) === filter
}

function maintainDecisions(item: Entry, screening?: Screening, other?: Entry) {
  const decisions = [
    item.screening,
    ...(item.screeningHistory ?? []),
    other?.screening,
    ...(other?.screeningHistory ?? []),
  ]
  const prior = new Map<string, Screening>()
  for (const entry of decisions) {
    if (!entry || (entry.status === screening?.status && entry.reason === screening.reason)) continue
    prior.set(entry.status + '-' + entry.reason, entry)
  }
  item.screening = screening
  if (prior.size) item.screeningHistory = [...prior.values()]
  else delete item.screeningHistory
}

export function screen(p: Project, id: string, screening?: Screening) {
  const item = entries(p).find((row) => row.id === id)
  if (!item || (screening?.status === 'excluded' && !screening.reason.trim())) return false
  maintainDecisions(item, screening)
  if (screening?.status === 'excluded') {
    p.comparisonIds = p.comparisonIds?.filter((key) => key !== id)
    if (hasPdf(item)) for (const cell of Object.values(item.checks ?? {})) if (cell) delete cell.selected
  }
  return true
}

export type ImportRow = {
  item: Citation
  existing?: Entry
  status: 'new' | 'duplicate' | 'paper' | 'candidate' | 'incomplete' | 'review'
  screening?: Screening
}

export function previewRecords(
  project: Pick<Project, 'papers' | 'candidates'>,
  records: Citation[],
  cached = false,
): ImportRow[] {
  const match = indexedMatches(entries(project))
  return batchRows(records, match, cached).map(({ item, status, competing }) => {
    if (status !== 'new') return { item, status }
    const options = match(item)
    if (!options.length) return { item, status }
    const existing = options[0]
    const exact = doiKey(item) && doiKey(item) === doiKey(existing)
    if (options.length !== 1 || (!exact && (competing || !datedTitle(item) || !datedTitle(existing))))
      return { item, status: 'review' }
    return { item, status: hasPdf(existing) ? 'paper' : 'candidate', existing, screening: existing.screening }
  })
}

// The user explicitly chose to keep a weak title match separate. A repeated
// confirmation, or an exact project DOI, must not create a second copy.
export function addIndependent(p: Project, item: Citation): string | undefined {
  const doi = doiKey(item)
  if (!item.title.trim() || (!doi && !titleKey(item))) return
  if (entries(p).some((f) => (doi && doiKey(f) === doi) || sameCitation(f, item))) return
  const id = uid()
  p.candidates = [{ ...copyCitation(item), id }, ...(p.candidates ?? [])]
  return id
}

export function addCandidates(project: Project, records: Citation[]) {
  const fresh = previewRecords(project, records).filter((r) => r.status === 'new')
  if (fresh.length) {
    project.candidates = [...fresh.map(({ item }) => ({ ...item, id: uid() })), ...(project.candidates ?? [])]
    project.filter = ''
    project.libraryFilter = 'all'
    delete project.libraryTopic
  }
  return fresh.length
}

type FileInfo = { id: string; name: string; size: number }
export function pairPdf(project: Project, candidateId: string, file: FileInfo) {
  const item = project.candidates?.find((row) => row.id === candidateId)
  if (!item) return '这条书目已变更，请重新选择。'
  const prior =
    project.papers.find((row) => row.id === file.id) ??
    project.removedPapers?.find((row) => row.paper.id === file.id)?.paper
  if (prior?.doi && item.doi && doiKey(prior) !== doiKey(item)) return '全文与书目的 DOI 不一致，请核对。'
  const existing = restorePaper(project, file.id)
  const paper = existing ?? createPaper(file.id, file.name, file.size)
  // Only replace a filename-derived placeholder. Keep matrix fields, excerpts and edits.
  if (!existing || paper.title === paper.fileName.replace(/\.pdf$/i, '')) paper.title = item.title
  paper.bibKey ||= item.bibKey
  paper.bib ||= copyBib(item.bib)
  paper.doi ||= item.doi
  paper.authors ||= item.authors
  paper.venue ||= item.venue
  paper.year ||= item.year
  paper.abstract ||= item.abstract
  paper.tags = tagsOf([paper.tags, item.tags].join(',')).join('，')
  if (!existing) project.papers.unshift(paper)
  absorbCandidate(project, paper, item, paper.screening ?? item.screening)
  return ''
}

export function absorbCandidate(project: Project, kept: Entry, absorbed: Candidate, decision?: Screening) {
  const id = kept.id
  maintainDecisions(kept, decision, absorbed)
  project.candidates = project.candidates?.filter((row) => row.id !== absorbed.id)
  pairTopicEntry(project, absorbed.id, id)
  if (project.libraryTopic === unfiled && project.topics?.some((t) => t.entryIds.includes(id)))
    delete project.libraryTopic
  if (project.comparisonIds?.includes(absorbed.id)) {
    project.comparisonIds = [...new Set(project.comparisonIds.map((key) => (key === absorbed.id ? id : key)))]
  }
  if (decision?.status === 'excluded') screen(project, id, decision)
  if (!inFilter(kept, project.libraryFilter)) project.libraryFilter = 'all'
  project.filter = ''
}
