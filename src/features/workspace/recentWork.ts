import { currentDraft, paperTab, type Place, type Project } from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { diagnose } from '../tools/shared'
import { label, type Hit } from './shared'

type Recent = { name: string; detail: string; place: Place; kind: string }

// A history entry stores the exact selection or reader split, even if a later visit changed the default tab.
export function recentPlaces(p: Project, limit = 6): Recent[] {
  const rows: Recent[] = []
  const added = new Set<string>()
  function add(place: Place) {
    if (rows.length >= limit || place.tab === 'home') return
    const { tab } = place
    let key: string = tab
    let name = label(p, tab),
      kind = name,
      detail = ''
    if (tab.startsWith('pdf:')) {
      const paper = p.papers.find((f) => paperTab(f.id) === tab)
      if (!paper) return
      kind = '阅读'
      detail = '第 ' + (place.peek?.page ?? place.focus?.page ?? place.page ?? paper.page) + ' 页'
    } else if (tab === 'write') {
      const draft = place.draftId ? p.drafts.find((d) => d.id === place.draftId) : currentDraft(p)
      if (!draft) return
      name = draft.title || '未命名文稿'
      key += draft.id
      kind = '文稿'
      const i = draft.blocks.findIndex((b) => b.id === place.cursor?.blockId)
      detail = [place.split ? '分屏' : '', i < 0 ? '' : '第 ' + (i + 1) + ' 段'].filter(Boolean).join(' · ')
    } else if (tab === 'notes') {
      const item = p.notes.find((n) => n.id === place.noteId)
      if (!item && place.noteId) return
      if (item) {
        name = noteTitle(item)
        key += item.id
        detail = item.web ? '网页' : item.source ? '第 ' + item.source.page + ' 页' : ''
      }
    } else if (tab === 'submission') {
      const s = p.submissions.find((s) => s.id === place.review?.submissionId)
      if (!s || p.submissions.some((other) => other.previousId === s.id)) return
      key += s.id
      name = s.venue
      const index = s.comments.findIndex((c) => c.id === place.review?.commentId)
      detail = '第 ' + (s.round ?? 1) + ' 轮 · ' + (index >= 0 ? '意见 ' + (index + 1) : s.status)
    } else if (tab === 'plan' && place.planId) {
      const plan = p.plans?.find((x) => x.id === place.planId)
      if (!plan) return
      key += plan.id
      name = plan.versions[0].text
      detail = plan.kind
    } else if (tab === 'matrix' || tab === 'papers') {
      detail = place.filter || p.topics?.find((t) => t.id === place.libraryTopic)?.name || ''
    } else if (tab === 'evidence') {
      detail =
        place.evidenceQuery || { map: '关系图', time: '时间线', list: '列表' }[place.evidenceView ?? 'list']
    } else if (tab === 'experiments') {
      detail = p.runs.length + ' 项'
    } else return
    if (added.has(key)) return
    added.add(key)
    rows.push({ name, detail, place, kind })
  }
  // Going back to the overview puts the work just left on the forward stack.
  if (p.view === 'home') for (const place of [...(p.history?.forward ?? [])].reverse()) add(place)
  for (const place of [...(p.history?.back ?? [])].reverse()) add(place)
  for (const d of p.drafts)
    if (d.blocks.some((b) => b.text.trim())) add({ tab: 'write', draftId: d.id, cursor: d.cursor })
  for (const f of p.papers) add({ tab: paperTab(f.id) })
  for (const n of p.notes.slice(0, 2)) add({ tab: 'notes', noteId: n.id, noteFilter: '' })
  if (p.runs.length) add({ tab: 'experiments' })
  for (const s of p.submissions) add({ tab: 'submission', review: { submissionId: s.id } })
  return rows
}

export function pendingChecks(p: Project): Hit[] {
  const rows: Hit[] = []
  const old = new Set(p.submissions.map((s) => s.previousId))
  for (const s of p.submissions) {
    if (old.has(s.id) || s.status === '录用' || s.status === '退稿') continue
    for (const comment of s.comments) {
      if (!comment.resolved)
        rows.push({
          tab: 'submission',
          title: comment.text,
          category: s.venue + (comment.recheck ? ' · 需复核' : ' · 待回复'),
          review: { submissionId: s.id, commentId: comment.id },
        })
    }
  }
  for (const draft of p.drafts) {
    if (!draft.blocks.some((b) => b.text.trim())) continue
    for (const issue of diagnose(p, draft)) {
      if (!['原文已移除', '原文缺失', '实验记录缺失', '待补内容', '数字未关联来源'].includes(issue.category))
        continue
      rows.push({ ...issue, category: draft.title + ' · ' + issue.category })
    }
  }
  const retried = new Set(p.runs.filter((r) => r.retry).map((r) => r.previousId))
  const registered = new Set(p.runs.filter((r) => r.outcome).map((r) => r.previousId))
  for (const run of p.runs) {
    if (run.status === '计划中' && !registered.has(run.id))
      rows.push({ title: run.name, category: '实验待登记', tab: 'experiments', runId: run.id })
    if (run.status === '失败' && !retried.has(run.id))
      rows.push({ title: run.name, category: '实验失败', tab: 'experiments', runId: run.id })
  }
  return rows
}
