import {
  currentDraft,
  paperTab,
  type Draft,
  type Place,
  type Project,
  type Viewport,
} from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { currentLocation, label } from './shared'
import { recentRun } from './recentRuns'

type Recent = { key: string; name: string; kind: string; detail: string; place: Place; reading?: Place }

function validView(p: Project, view?: Viewport) {
  if (
    !view ||
    !Number.isSafeInteger(view.page) ||
    view.page < 1 ||
    !p.papers.some((paper) => paper.id === view.paperId)
  )
    return
  const focus = view.focus
  return focus && (focus.paperId !== view.paperId || focus.page !== view.page)
    ? { ...view, focus: undefined }
    : view
}
function cursorAt(draft: Draft, requested: Draft['cursor']) {
  for (const cursor of [requested, draft.cursor]) {
    if (!cursor) continue
    const block = draft.blocks.find((b) => b.id === cursor.blockId)
    if (!block) continue
    const clamp = (n: number) => Math.max(0, Math.min(n, block.text.length))
    const offset = clamp(cursor.offset)
    const end = cursor.end === undefined ? undefined : clamp(cursor.end)
    return { ...cursor, offset, ...(end === undefined ? {} : { end }) }
  }
}

function position(p: Project, raw: Place): Recent | undefined {
  const { tab } = raw
  if (tab === 'home') return
  const place = { ...raw }
  delete place.runId
  delete place.split
  let key: string = tab
  let name = label(p, tab),
    kind = name,
    detail = ''
  let reading: Place | undefined
  if (tab.startsWith('pdf:')) {
    const paper = p.papers.find((f) => paperTab(f.id) === tab)
    if (!paper) return
    if (place.peek?.paperId !== paper.id) delete place.peek
    else place.peek = validView(p, place.peek)
    if (place.focus?.paperId !== paper.id || (place.peek && place.peek.page !== place.focus.page))
      delete place.focus
    const page = place.peek?.page ?? place.focus?.page ?? place.page ?? paper.page
    const temporary = !!(place.peek || place.focus)
    kind = temporary ? '查引' : '阅读'
    detail = '第 ' + page + ' 页'
    if (temporary && page !== paper.page)
      reading = { tab, page: paper.page, scroll: paper.scroll, zoom: paper.zoom, spread: paper.spread }
  } else if (tab === 'write') {
    const draft = place.draftId ? p.drafts.find((d) => d.id === place.draftId) : currentDraft(p)
    if (!draft) return
    place.draftId = draft.id
    place.cursor = cursorAt(draft, place.cursor)
    place.split = validView(p, raw.split)
    name = draft.title || '未命名文稿'
    key += draft.id
    kind = '文稿'
    const i = draft.blocks.findIndex((b) => b.id === place.cursor?.blockId)
    detail = [i < 0 ? '' : '第 ' + (i + 1) + ' 段', place.split ? '分屏第 ' + place.split.page + ' 页' : '']
      .filter(Boolean)
      .join(' · ')
  } else if (tab === 'notes') {
    const item = p.notes.find((n) => n.id === place.noteId)
    if (!item && place.noteId) return
    if (item) {
      name = noteTitle(item)
      key += item.id
      detail = item.web ? '网页' : item.source ? '第 ' + item.source.page + ' 页' : ''
    }
  } else if (tab === 'mindmap') {
    const map = p.mindMaps?.find((item) => item.id === place.mindMapId)
    if (!map) return
    key += map.id
    name = map.nodes[0].topic
    detail = map.nodes.length + ' 个节点'
  } else if (tab === 'submission') {
    const s = p.submissions.find((s) => s.id === place.review?.submissionId)
    if (!s || p.submissions.some((other) => other.previousId === s.id)) return
    key += s.id
    name = s.venue
    const index = s.comments.findIndex((c) => c.id === place.review?.commentId)
    detail = '第 ' + (s.round ?? 1) + ' 轮 · ' + (index >= 0 ? '意见 ' + (index + 1) : s.status)
  } else if (tab === 'matrix' || tab === 'papers') {
    detail = place.filter || p.topics?.find((t) => t.id === place.libraryTopic)?.name || ''
  } else if (tab === 'evidence') {
    detail =
      place.evidenceQuery || { map: '关系图', time: '时间线', list: '列表' }[place.evidenceView ?? 'list']
  } else if (tab === 'experiments') {
    detail = p.runs.length + ' 项'
  } else if (tab === 'plots') {
    const plot = p.plots?.find((item) => item.id === place.plotId)
    if (!plot) return
    key += plot.id
    name = plot.name
  } else return
  return { key, name, kind, detail, place, reading }
}

function* historyRows(p: Project) {
  const stacks = p.view === 'home' ? [p.history?.forward, p.history?.back] : [p.history?.back]
  const runs = p.recentRunIds ?? []
  for (const stack of stacks) {
    if (!stack) continue
    for (let i = stack.length - 1; i >= 0; i--) {
      const place = stack[i]
      const explicit = place.runId && recentRun(p, place.runId)
      if (explicit) yield explicit
      if (place.tab === 'experiments') {
        if (explicit) continue
        let count = 0
        for (const id of runs) {
          const visit = recentRun(p, id)
          if (!visit) continue
          yield visit
          if (++count === 2) break
        }
        if (count) continue
      }
      const row = position(p, place)
      if (row) yield row
    }
  }
}

// A project switcher exposes the current type and location only. No note,
// experiment contents, project query or invented fallback visit is included.
export function projectPosition(p: Project): { label: string; place: Place } | undefined {
  const row = p.view === 'home' ? historyRows(p).next().value : position(p, currentLocation(p))
  if (!row) {
    if (p.view === 'submission') return { label: label(p, p.view), place: { tab: p.view } }
    return
  }
  const { kind, detail, place } = row
  const showDetail = !['papers', 'matrix', 'evidence'].includes(place.tab)
  return { label: [kind, showDetail && detail].filter(Boolean).join(' · '), place }
}

export function recentPlaces(p: Project, limit = 6): Recent[] {
  const rows: Recent[] = []
  const seen = new Set<string>()
  function add(row?: Recent) {
    if (!row || seen.has(row.key) || rows.length >= limit) return
    seen.add(row.key)
    rows.push(row)
  }
  for (const row of historyRows(p)) {
    add(row)
    if (rows.length >= limit) return rows
  }
  for (const id of p.recentRunIds ?? []) add(recentRun(p, id))
  for (const d of p.drafts) {
    if (rows.length >= limit) return rows
    if (d.blocks.some((b) => b.text.trim()))
      add(position(p, { tab: 'write', draftId: d.id, cursor: d.cursor }))
  }
  for (const f of p.papers) {
    if (rows.length >= limit) return rows
    add(position(p, { tab: paperTab(f.id) }))
  }
  for (const n of p.notes.slice(0, 2)) add(position(p, { tab: 'notes', noteId: n.id, noteFilter: '' }))
  if (p.runs.length && !rows.some((r) => r.place.runId)) add(position(p, { tab: 'experiments' }))
  for (const s of p.submissions) {
    if (rows.length >= limit) return rows
    add(position(p, { tab: 'submission', review: { submissionId: s.id } }))
  }
  return rows
}
