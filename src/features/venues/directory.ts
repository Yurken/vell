import type { Project, Submission, Reference } from '../../shared/model'
import { doiKey, entries, titleKey } from '../library/records'
import { references } from '../writing/shared'
import { cleanVenue, kindLabels, venueKey } from './shared'
import type { Venue } from './types'

type Work = {
  title: string
  year: string
  doi: string
  cited: boolean
  included: boolean
  papers: { id: string; name: string }[]
}
type History = { id: string; title: string; status: Submission['status']; round?: number }

export type VenueRow = {
  key: string
  venue: Venue
  saved?: Venue
  works: Work[]
  history: History[]
  cited: number
  included: number
}
type SourceProject = Pick<Project, 'drafts' | 'draftId' | 'papers' | 'candidates' | 'submissions' | 'venues'>

export function venueDirectory(project: SourceProject): VenueRow[] {
  const rows = new Map<string, VenueRow>()
  const workIndex = new Map<string, Map<string, Work>>()
  function rowFor(name: string, saved?: Venue) {
    const key = venueKey(name)
    const savedRow = rows.get(key)
    if (savedRow) return savedRow
    const venue = saved ? cleanVenue(saved) : { id: 'discovered:' + key, name: name.trim() }
    const row: VenueRow = { key, venue, saved, works: [], history: [], cited: 0, included: 0 }
    rows.set(key, row)
    workIndex.set(key, new Map())
    return row
  }

  for (const venue of project.venues ?? []) if (venue.name.trim()) rowFor(venue.name, venue)
  const drafts = new Map(project.drafts.map((d) => [d.id, d]))
  const draft = drafts.get(project.draftId)

  const entriesById = new Map(entries(project).map((item) => [item.id, item]))
  const pdfs = new Map(project.papers.map((paper) => [paper.id, paper]))
  function indexWork(paper: Reference, cited: boolean, included: boolean) {
    if (!paper.venue?.trim()) return
    const row = rowFor(paper.venue)
    const index = workIndex.get(row.key)!
    const doi = doiKey(paper)
    const key = doi
      ? 'doi:' + doi
      : 'title:' + titleKey({ ...paper, abstract: '', tags: '' }) + '|' + paper.year
    const work: Work = index.get(key) ?? {
      title: paper.title,
      year: paper.year,
      doi: paper.doi,
      cited: false,
      included: false,
      papers: [],
    }
    // A DOI or title identifies a work, never the particular file to open.
    const pdf = pdfs.get(paper.id)
    if (pdf && !work.papers.some((copy) => copy.id === pdf.id))
      work.papers.push({ id: pdf.id, name: pdf.fileName.split(/[\\/]/).pop() || pdf.title })
    work.cited ||= cited
    work.included ||= included
    index.set(key, work)
  }
  // Restored drafts may cite a different venue than the live library record.
  if (draft)
    for (const ref of references(project, draft)) {
      if (entriesById.get(ref.id)?.screening?.status !== 'excluded') indexWork(ref, true, false)
    }
  for (const paper of entriesById.values()) {
    if (paper.screening?.status !== 'excluded')
      indexWork(paper, false, paper.screening?.status === 'included')
  }
  for (const submission of project.submissions) {
    if (!submission.venue.trim()) continue
    const row = rowFor(submission.venue)
    row.history.push({
      id: submission.id,
      title: submission.snapshot?.title || drafts.get(submission.draftId)?.title || '未命名文稿',
      status: submission.status,
      round: submission.round,
    })
  }
  for (const row of rows.values()) {
    row.works = [...workIndex.get(row.key)!.values()].sort(
      (a, b) => Number(b.cited) - Number(a.cited) || Number(b.included) - Number(a.included),
    )
    row.cited = row.works.filter((w) => w.cited).length
    row.included = row.works.filter((w) => w.included).length
  }
  return [...rows.values()]
}

export const views = { all: '全部', followed: '已关注', related: '项目推荐' }
export type VenueView = keyof typeof views
export const scopes = {
  all: '全部刊会',
  ...kindLabels,
  deadline: '尚未截止',
  expired: '已截止',
  manual: '已保存',
}
export type VenueScope = keyof typeof scopes

export function filterVenues(
  rows: VenueRow[],
  query: string,
  view: VenueView,
  scope: VenueScope,
  today: string,
) {
  const words = venueKey(query).split(' ').filter(Boolean)
  return rows
    .filter(({ venue, works, history, saved }) => {
      if (view === 'followed' && !venue.followed) return false
      // Submission outcomes alone do not imply suitability.
      if (view === 'related' && !works.length) return false
      if ((scope === 'journal' || scope === 'conference') && venue.kind !== scope) return false
      if (scope === 'deadline' && (!venue.deadline || venue.deadline < today)) return false
      if (scope === 'expired' && (!venue.deadline || venue.deadline >= today)) return false
      if (scope === 'manual' && !saved) return false
      if (!words.length) return true
      const text = venueKey(
        [
          venue.name,
          venue.note,
          venue.url,
          venue.deadline,
          venue.kind && kindLabels[venue.kind],
          ...works.map((w) => [w.title, w.doi, w.year].join(' ')),
          ...history.map((h) => h.title),
        ]
          .filter(Boolean)
          .join(' '),
      )
      return words.every((word) => text.includes(word))
    })
    .sort((a, b) => {
      if (scope === 'deadline' || scope === 'expired') {
        const order = a.venue.deadline!.localeCompare(b.venue.deadline!)
        if (order) return scope === 'deadline' ? order : -order
      }
      const byName = a.venue.name.localeCompare(b.venue.name, 'zh-CN')
      if (view === 'related')
        return b.cited - a.cited || b.included - a.included || b.works.length - a.works.length || byName
      return Number(!!b.venue.followed) - Number(!!a.venue.followed) || byName
    })
}

export function reasons(row: VenueRow) {
  return [
    row.works.length && '项目文献 ' + row.works.length + ' 篇',
    row.cited && '现稿引用 ' + row.cited + ' 篇',
    row.included && '已纳入 ' + row.included + ' 篇',
    row.history.length && '投稿记录 ' + row.history.length + ' 条',
  ]
    .filter(Boolean)
    .join(' · ')
}
