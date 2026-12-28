import { rememberSplit } from './splitState'
import {
  currentDraft,
  paperTab,
  uid,
  type Project,
  type Tab,
  type Source,
  type Paper,
  type Note,
} from '../../shared/model'

export type Location = import('../../shared/model').Place
export function currentLocation(project: Project): Location {
  const paper = project.papers.find((p) => paperTab(p.id) === project.view)
  const draft = currentDraft(project)
  const tab = project.view
  return {
    tab,
    focus: project.focus,
    returnTo: project.returnTo,
    peek: project.peek,
    split: project.split,
    page: paper?.page,
    scroll: paper?.scroll,
    zoom: paper?.zoom,
    spread: paper?.spread ?? false,
    offset: project.scrolls[tab] ?? 0,
    ...(tab === 'notes' && { noteId: project.noteId, noteFilter: project.noteFilter }),
    ...(tab === 'submission' && { review: project.review }),
    ...(tab === 'plan' && { planId: project.planId }),
    ...(tab === 'evidence' && {
      evidenceFilter: project.evidenceFilter,
      evidenceView: project.evidenceTimeline ? 'time' : project.evidenceMap ? 'map' : 'list',
      evidenceQuery: project.evidenceQuery ?? '',
    }),
    ...((tab === 'papers' || tab === 'matrix') && {
      filter: project.filter,
      libraryTopic: project.libraryTopic ?? '',
      libraryFilter: project.libraryFilter ?? 'all',
    }),
    ...(tab === 'write' && { draftId: draft.id, cursor: draft.cursor }),
  }
}

export function navigate(p: Project, dest: Location): boolean {
  const { tab, focus, returnTo } = dest
  let peek = dest.peek
  if (tab.startsWith('pdf:')) {
    const paper = p.papers.find((item) => paperTab(item.id) === tab)
    if (!paper) return false
    if (!peek && focus?.paperId === paper.id) {
      peek = { paperId: paper.id, page: focus.page, scroll: 0, zoom: paper.zoom, spread: paper.spread, focus }
    } else if (!peek && dest.page) {
      paper.page = dest.page
      paper.scroll = dest.scroll ?? 0
      paper.zoom = dest.zoom ?? paper.zoom
      paper.spread = dest.spread ?? paper.spread
    }
  }
  const draft = p.drafts.find((d) => d.id === dest.draftId)
  if (draft) {
    p.draftId = draft.id
    if (dest.cursor && draft.blocks.some((b) => b.id === dest.cursor?.blockId)) draft.cursor = dest.cursor
  }
  if (dest.noteId !== undefined) p.noteId = dest.noteId
  if (dest.noteFilter !== undefined) p.noteFilter = dest.noteFilter
  if (tab === 'plan' && 'planId' in dest) p.planId = dest.planId
  if (tab === 'evidence' && 'evidenceFilter' in dest) p.evidenceFilter = dest.evidenceFilter
  if (dest.evidenceView) {
    p.evidenceMap = dest.evidenceView === 'map'
    p.evidenceTimeline = dest.evidenceView === 'time'
    p.evidenceQuery = dest.evidenceQuery
  }
  if (dest.review) {
    const review = { ...dest.review }
    const selected = p.submissions
      .find((s) => s.id === review.submissionId)
      ?.comments.find((c) => c.id === review.commentId)
    if (selected) {
      if (
        (review.filter === 'resolved' && !selected.resolved) ||
        (review.filter === 'pending' && selected.resolved)
      )
        review.filter = 'all'
      const term = review.query?.trim().toLowerCase()
      if (term && ![selected.text, selected.reply].some((text) => text.toLowerCase().includes(term)))
        review.query = ''
    }
    p.review = review
  }
  if (dest.libraryFilter) p.libraryFilter = dest.libraryFilter
  if (dest.libraryTopic !== undefined)
    p.libraryTopic =
      dest.libraryTopic === 'unfiled' || p.topics?.some((t) => t.id === dest.libraryTopic)
        ? dest.libraryTopic
        : undefined
  if (dest.filter !== undefined) p.filter = dest.filter
  if (dest.offset !== undefined) p.scrolls[tab] = dest.offset
  rememberSplit(p)
  p.split = dest.split
  p.peek = peek
  p.focus = focus
  p.returnTo = returnTo
  p.view = tab
  if (!p.tabs.includes(tab)) p.tabs.push(tab)
  return true
}

export function remember(p: Project, from: Location) {
  const history = (p.history ??= { back: [], forward: [] })
  history.back = [...history.back.slice(-39), from]
  history.forward = []
}
export function travel(p: Project, direction: 'back' | 'forward') {
  const history = p.history
  if (!history) return
  const other = direction === 'back' ? 'forward' : 'back'
  const from = currentLocation(p)
  while (history[direction].length) {
    const to = history[direction].pop()!
    if (navigate(p, to)) {
      history[other].push(from)
      return to
    }
  }
}
const labels = {
  home: '项目概览',
  papers: '文献库',
  notes: '笔记',
  write: '写作',
  experiments: '实验',
  submission: '投稿',
  matrix: '文献对比',
  plan: '研究计划',
  evidence: '证据关系',
  tools: '工具',
}
export const tabs = Object.keys(labels) as (keyof typeof labels)[]
export function label(p: Project, tab: Tab): string {
  if (tab === 'write') return currentDraft(p).title
  if (tab.startsWith('pdf:')) return p.papers.find((f) => paperTab(f.id) === tab)?.title ?? '文献'
  return labels[tab as keyof typeof labels]
}
export function createPaper(id: string, name: string, size: number): Paper {
  return {
    id,
    title: name.replace(/\.pdf$/i, '') || name,
    fileName: name,
    size,
    page: 1,
    zoom: 100,
    scroll: 0,
    authors: '',
    year: '',
    doi: '',
    tags: '',
    method: '',
    dataset: '',
    result: '',
    added: Date.now(),
  }
}
export const newNote = (text: string, source?: Source): Note => ({
  id: uid(),
  text,
  source,
  modified: Date.now(),
})

export type Hit = {
  venue?: import('../venues/types').Venue
  submissionField?: keyof import('../../shared/model').SubmissionMaterials
  matrixCell?: import('../../shared/model').Block['matrixCell']
  title: string
  category: string
  tab: Tab
  source?: Source
  draftId?: string
  noteId?: string
  runId?: string
  fromRunId?: string
  submittedBlockId?: string
  submitted?: boolean
  comparisonId?: string
  candidateId?: string
  planId?: string
  review?: Project['review']
  passage?: { blockId: string; offset: number; length: number }
}
export function find(p: Project, query: string): Hit[] {
  const q = query.trim().toLocaleLowerCase()
  const includes = (s: string) => s.toLocaleLowerCase().includes(q)
  const hits: Hit[] = []
  for (const paper of p.papers) {
    if (
      includes(
        [
          paper.title,
          paper.fileName,
          paper.authors,
          paper.doi,
          paper.venue,
          paper.bibKey,
          paper.abstract,
          paper.tags,
          paper.year,
        ].join(' '),
      )
    )
      hits.push({ title: paper.title, tab: paperTab(paper.id), category: '文献' })
    if (q) {
      for (const a of paper.annotations ?? []) {
        const text = [a.note, a.source.quote].find(includes)
        if (text)
          hits.push({
            title: text,
            tab: paperTab(paper.id),
            source: a.source,
            category: '标注 · ' + paper.title + ' · 第 ' + a.source.page + ' 页',
          })
      }
      for (const field of ['method', 'dataset', 'result'] as const)
        if (includes(paper[field]))
          hits.push({
            title: paper[field],
            tab: 'matrix',
            comparisonId: paper.id,
            matrixCell: { paperId: paper.id, field },
            source: paper.evidence?.[field],
            category: '文献对比 · ' + paper.title,
          })
    }
  }
  for (const c of p.candidates ?? []) {
    if (includes([c.title, c.authors, c.venue, c.year, c.doi, c.bibKey, c.tags, c.abstract].join(' ')))
      hits.push({
        title: c.title,
        tab: 'papers',
        category: c.abstract ? '文献 · 仅摘要' : '文献 · 仅书目',
        candidateId: c.id,
      })
  }
  for (const n of p.notes) {
    if (includes([n.text, n.source?.quote, n.web?.title, n.web?.url, n.web?.quote].join(' ')))
      hits.push({
        title: n.text || n.source?.quote || '空白笔记',
        tab: 'notes',
        category: '笔记',
        noteId: n.id,
      })
  }
  for (const d of p.drafts) {
    if (includes(d.title)) hits.push({ title: d.title, category: '文稿', tab: 'write', draftId: d.id })
    if (q)
      for (const b of d.blocks) {
        const offset = b.text.toLocaleLowerCase().indexOf(q)
        if (offset < 0) continue
        const title =
          (offset > 18 ? '…' : '') + b.text.slice(Math.max(0, offset - 18), offset + q.length + 50)
        hits.push({
          title,
          category: d.title,
          tab: 'write',
          draftId: d.id,
          passage: { blockId: b.id, offset, length: q.length },
        })
      }
  }
  for (const item of p.plans ?? []) {
    const text = item.versions[0].text
    if (includes(text)) hits.push({ title: text, tab: 'plan', category: item.kind, planId: item.id })
  }
  for (const r of p.runs)
    if (
      includes(
        [
          r.name,
          r.config,
          r.result,
          r.log,
          r.failure,
          r.environment,
          r.revision,
          r.dataVersion,
          r.repository,
        ].join(' '),
      )
    )
      hits.push({ title: r.name, category: '实验', tab: 'experiments', runId: r.id })
  for (const entry of p.submissions) {
    if (q && entry.materials) {
      for (const field of ['abstract', 'letter', 'review'] as const) {
        const text = entry.materials[field]
        if (includes(text))
          hits.push({
            title: text,
            category: entry.venue + ' · ' + { abstract: '摘要', letter: '投稿信', review: '预审意见' }[field],
            tab: 'submission',
            review: { submissionId: entry.id },
            submissionField: field,
          })
      }
    }
    if (includes(entry.venue))
      hits.push({
        title: entry.venue,
        category: '投稿',
        tab: 'submission',
        review: { submissionId: entry.id },
      })
    if (q)
      for (const c of entry.comments) {
        const text = [c.text, c.reply].find(includes)
        if (text)
          hits.push({
            title: text,
            category: entry.venue + ' · ' + (text === c.text ? '审稿意见' : '回复'),
            tab: 'submission',
            review: { submissionId: entry.id, commentId: c.id },
          })
      }
  }
  for (const tab of tabs) if (includes(labels[tab])) hits.push({ title: labels[tab], category: '前往', tab })
  return hits
}
