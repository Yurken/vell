import { uid, type Paper, type Project } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { restorePaper } from './removal'
import { cleanDoi } from './bibliography'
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

const fold = (value: string) => value.normalize('NFKC').toLowerCase()
export const doiKey = (item: Pick<Citation, 'doi'>) => fold(cleanDoi(item.doi.trim()))
export const titleKey = (item: Entry | Citation) => fold(item.title).replace(/[\p{P}\s]+/gu, '')
export type ImportRow = {
  item: Citation
  existing?: Entry
  status: 'new' | 'duplicate' | 'paper' | 'candidate' | 'incomplete'
  screening?: Screening
}

export function citationKey(item: Citation) {
  const doi = doiKey(item)
  return doi ? 'doi:' + doi : 'title:' + titleKey(item) + '|' + item.year
}

// Prefer DOI, then an exact normalized title with no conflicting year or DOI.
// An imported record can never silently overwrite a manually edited project entry.
export function previewRecords(
  project: Pick<Project, 'papers' | 'candidates'>,
  records: Citation[],
): ImportRow[] {
  type Indexed = { item: Entry | Citation; status: 'candidate' | 'paper' | 'duplicate' }
  const byDoi = new Map<string, Indexed>(),
    byTitle = new Map<string, Indexed[]>()
  function register(entry: Indexed) {
    const doi = doiKey(entry.item),
      title = titleKey(entry.item)
    if (doi && !byDoi.has(doi)) byDoi.set(doi, entry)
    const list = byTitle.get(title) ?? []
    list.push(entry)
    byTitle.set(title, list)
  }
  for (const item of entries(project)) register({ item, status: hasPdf(item) ? 'paper' : 'candidate' })
  return records.map((item) => {
    if (!item.title.trim()) return { item, status: 'incomplete' }
    const doi = doiKey(item)
    const match =
      byDoi.get(doi) ??
      byTitle
        .get(titleKey(item))
        ?.find(
          ({ item: known }) =>
            (!doi || !doiKey(known)) && (!item.year || !known.year || item.year === known.year),
        )
    if (match) {
      if (match.status === 'duplicate') {
        // Keep the richest variant from this import, not just the first row.
        const prior = match.item
        prior.abstract ||= item.abstract
        prior.bibKey ||= item.bibKey
        prior.doi ||= item.doi
        prior.year ||= item.year
        prior.authors ||= item.authors
        prior.venue ||= item.venue
        prior.tags = tagsOf([prior.tags, item.tags].join(',')).join('，')
        if (doi) byDoi.set(doi, match)
      }
      return {
        item,
        status: match.status,
        existing: 'id' in match.item && match.status !== 'duplicate' ? match.item : undefined,
        screening: 'screening' in match.item ? match.item.screening : undefined,
      }
    }
    const copy = { ...item }
    register({ item: copy, status: 'duplicate' })
    return { item: copy, status: 'new' }
  })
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
