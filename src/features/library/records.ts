import { uid, type Paper, type Project } from '../../shared/model'
import { createPaper } from '../workspace/shared'
import { cleanDoi } from './bibliography'
import type { Candidate, Citation, Screening } from './types'
import { tagsOf } from './shared'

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

export function screen(p: Project, id: string, screening?: Screening) {
  const item = entries(p).find((row) => row.id === id)
  if (!item || (screening?.status === 'excluded' && !screening.reason.trim())) return false
  item.screening = screening
  if (screening?.status === 'excluded') {
    p.comparisonIds = p.comparisonIds?.filter((key) => key !== id)
    if (hasPdf(item)) for (const cell of Object.values(item.checks ?? {})) if (cell) delete cell.selected
  }
  return true
}

const fold = (value: string) => value.normalize('NFKC').toLowerCase()
const doiKey = (item: Pick<Citation, 'doi'>) => fold(cleanDoi(item.doi.trim()))
const titleKey = (item: Entry | Citation) => fold(item.title).replace(/[\p{P}\s]+/gu, '')
export type ImportRow = {
  item: Citation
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
        prior.doi ||= item.doi
        prior.year ||= item.year
        prior.authors ||= item.authors
        prior.tags = tagsOf([prior.tags, item.tags].join(',')).join('，')
        if (doi) byDoi.set(doi, match)
      }
      return {
        item,
        status: match.status,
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
  }
  return fresh.length
}

type FileInfo = { id: string; name: string; size: number }
export function pairPdf(project: Project, candidateId: string, file: FileInfo) {
  const item = project.candidates?.find((row) => row.id === candidateId)
  if (!item) return '这条书目已变更，请重新选择。'
  const existing = project.papers.find((row) => row.id === file.id)
  if (existing?.doi && item.doi && doiKey(existing) !== doiKey(item))
    return '全文与书目的 DOI 不一致，请核对。'
  const paper = existing ?? createPaper(file.id, file.name, file.size)
  // Only replace a filename-derived placeholder. Keep matrix fields, excerpts and edits.
  if (!existing || paper.title === paper.fileName.replace(/\.pdf$/i, '')) paper.title = item.title
  paper.doi ||= item.doi
  paper.authors ||= item.authors
  paper.year ||= item.year
  paper.abstract ||= item.abstract
  paper.tags = tagsOf([paper.tags, item.tags].join(',')).join('，')
  paper.screening ??= item.screening
  if (!existing) project.papers.unshift(paper)
  project.candidates = project.candidates?.filter((row) => row.id !== candidateId)
  if (project.comparisonIds?.includes(candidateId)) {
    project.comparisonIds = [
      ...new Set(project.comparisonIds.map((id) => (id === candidateId ? file.id : id))),
    ]
  }
  project.libraryFilter = 'all'
  project.filter = ''
  return ''
}
