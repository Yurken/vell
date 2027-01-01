import { cursorAt } from '../writing/texPosition'
import { rememberSplit } from './splitState'
import { recentItems, rememberDocument, rememberItem } from './recentItems'
import {
  currentDraft,
  paperTab,
  uid,
  type Project,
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
    ...(tab === 'mindmap' && { mindMapId: project.mindMapId, mindNodeId: project.mindNodeId }),
    ...(tab === 'plots' && { plotId: project.plotId }),
    ...(tab === 'submission' && { review: project.review }),
    ...(tab === 'home' && { planId: project.planId ?? project.plans?.[0]?.id }),
    ...(tab === 'evidence' && {
      evidenceFilter: project.evidenceFilter,
      evidenceView: project.evidenceTimeline ? 'time' : project.evidenceMap ? 'map' : 'list',
      evidenceQuery: project.evidenceQuery ?? '',
    }),
    ...((tab === 'papers' || tab === 'matrix') && {
      filter: project.filter,
      libraryTopic: project.libraryTopic ?? '',
      libraryFilter: project.libraryFilter ?? 'all',
      librarySort: project.librarySort ?? 'default',
      libraryPage: { ...project.libraryPage },
    }),
    ...(tab === 'write' && { draftId: draft.id, cursor: draft.cursor }),
  }
}

export function navigate(p: Project, dest: Location): boolean {
  const { tab, focus, returnTo } = dest
  const previous = recentItems(p)
  let peek = dest.peek
  if (tab === 'plots' && dest.plotId) {
    if (!p.plots?.some((plot) => plot.id === dest.plotId)) return false
    p.plotId = dest.plotId
  }
  if (tab === 'mindmap' && dest.mindMapId) {
    const map = p.mindMaps?.find((item) => item.id === dest.mindMapId)
    if (!map) return false
    p.mindMapId = map.id
    p.mindNodeId = map.nodes.find((node) => node.id === dest.mindNodeId)?.id ?? map.nodes[0].id
  }
  if (tab.startsWith('pdf:')) {
    const paper = p.papers.find((item) => paperTab(item.id) === tab)
    if (!paper) return false
    if (!peek && focus?.paperId === paper.id) {
      peek = { paperId: paper.id, page: focus.page, scroll: 0, zoom: paper.zoom, spread: paper.spread, focus }
    } else if (!peek && dest.page) {
      const restored = {
        ...paper,
        page: dest.page,
        scroll: dest.scroll ?? 0,
        zoom: dest.zoom ?? paper.zoom,
        spread: dest.spread ?? paper.spread,
      }
      p.papers = p.papers.map((f) => (f === paper ? restored : f))
    }
  }
  // Only leaving an active split parks it. Explicitly closing it must stick.
  if (tab === 'write') delete p.pausedSplitDraftId
  else if (p.view === 'write') p.pausedSplitDraftId = p.split ? p.draftId : undefined
  const draft = p.drafts.find((d) => d.id === dest.draftId)
  if (draft) {
    p.draftId = draft.id
    const cursor = dest.cursor && cursorAt(draft, dest.cursor)
    if (cursor) p.drafts = p.drafts.map((d) => (d === draft ? { ...draft, cursor } : d))
  }
  if (dest.noteId !== undefined) p.noteId = dest.noteId
  if (dest.noteFilter !== undefined) p.noteFilter = dest.noteFilter
  if (tab === 'home' && 'planId' in dest) p.planId = dest.planId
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
  if (dest.librarySort) p.librarySort = dest.librarySort
  if (dest.libraryPage && tab === 'papers')
    p.libraryPage = { ...p.libraryPage, papers: dest.libraryPage.papers }
  if (dest.libraryPage && tab === 'matrix')
    p.libraryPage = { ...p.libraryPage, matrix: dest.libraryPage.matrix, left: dest.libraryPage.left }
  if (dest.libraryTopic !== undefined)
    p.libraryTopic =
      dest.libraryTopic === 'unfiled' || p.topics?.some((t) => t.id === dest.libraryTopic)
        ? dest.libraryTopic
        : undefined
  if (dest.filter !== undefined) p.filter = dest.filter
  if (dest.offset !== undefined) p.scrolls = { ...p.scrolls, [tab]: dest.offset }
  rememberSplit(p)
  p.split = dest.split
  p.peek = peek
  p.focus = focus
  p.returnTo = returnTo
  p.view = tab
  if (!p.tabs.includes(tab)) p.tabs = [...p.tabs, tab]
  p.recentItems ??= previous
  rememberDocument(p)
  if (tab === 'write' && p.split) rememberItem(p, { kind: 'pdf', id: p.split.paperId })
  if (dest.runId) rememberItem(p, { kind: 'run', id: dest.runId })
  return true
}

export function remember(p: Project, from: Location) {
  p.history = { back: [...(p.history?.back.slice(-39) ?? []), from], forward: [] }
}
export function travel(p: Project, direction: 'back' | 'forward') {
  if (!p.history) return
  const history = (p.history = { back: p.history.back.slice(), forward: p.history.forward.slice() })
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
export { find, label, tabs, type Hit } from './find'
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
