import { currentDraft, type MindMap, type MindNode, type Note, type Project } from '../../shared/model'
import { validLocation } from '../library/reviewHistory'
import { columns, keys } from '../library/shared'
import { orderedMindNodes } from '../mindmap/maps'
import { shortTopic } from '../mindmap/references'
import { location, usesOf } from '../notes/adoption'
import { description, indexNotes } from '../notes/links'
import { noteTitle, searchNotes } from '../notes/shared'
import { archived, checklist } from '../submission/revisions'
import { projectNames } from '../workspace/projectNames'
import type { PanelContent, PanelRow } from './panelTypes'

type WritingMode = 'outline' | 'links' | 'checklist' | 'comments' | 'branches' | 'tasks'

function outline(p: Project): PanelContent {
  const draft = currentDraft(p)
  const blocks = draft?.blocks ?? []
  const headings = blocks.some((b) => b.section && b.text.trim())
  const rows: PanelRow[] = []
  for (const [i, block] of blocks.entries()) {
    if (headings && !block.section) continue
    const title = shortTopic(block.text) || block.image?.name
    if (!title) continue
    const passage = { blockId: block.id, offset: 0, length: 0 }
    rows.push({
      id: 'outline:' + draft.id + ':' + block.id,
      title,
      detail: '第 ' + (i + 1) + ' 段',
      target: { hit: { tab: 'write', title, category: draft.title, draftId: draft.id, passage } },
    })
  }
  return { rows, empty: '当前文稿暂无正文' }
}

function nodeRow(map: MindMap, node: MindNode, group?: string, detail?: string): PanelRow {
  const title = shortTopic(node.topic) || '未命名节点'
  return {
    id: 'node:' + map.id + ':' + node.id,
    title,
    group,
    detail,
    target: { hit: { tab: 'mindmap', title, category: '思维导图', mindMapId: map.id, mindNodeId: node.id } },
  }
}

function links(p: Project): PanelContent {
  const index = indexNotes(p.notes)
  let note = p.noteId ? index.byId.get(p.noteId) : undefined
  if (!note) {
    const matches = searchNotes(p.notes, p.papers, p.noteFilter ?? '', index)
    note = matches.find((n) => n.pinned) ?? matches[0] ?? p.notes[0]
  }
  if (!note) return { rows: [], empty: '暂无笔记' }

  const rows: PanelRow[] = []
  const source = note.source
  const paper = source && p.papers.find((item) => item.id === source.paperId)
  if (source && paper && validLocation(paper.id, source))
    rows.push({
      id: 'source:' + note.id,
      group: '原文',
      title: paper.title,
      detail: ['第 ' + source.page + ' 页', shortTopic(source.quote)].filter(Boolean).join(' · '),
      target: { source },
    })
  if (paper)
    for (const [i, { source, scope }] of (note.premises ?? []).entries())
      rows.push({
        id: 'premise:' + note.id + ':' + i,
        group: '前提',
        title: '第 ' + source.page + ' 页 · ' + shortTopic(source.quote),
        detail: scope,
        target: { source },
      })

  function addNote(other: Note, group: string) {
    const title = shortTopic(noteTitle(other))
    const detail = shortTopic(description(other))
    rows.push({
      id: group + ':' + other.id,
      title,
      group,
      detail: detail === title ? undefined : detail,
      target: { hit: { tab: 'notes', title, category: '笔记', noteId: other.id } },
    })
  }
  const outgoing = new Set([note.id])
  for (const link of index.parsed.get(note.id)?.links ?? []) {
    const matches = index.resolve(note, link)
    if (matches.length !== 1 || outgoing.has(matches[0].id)) continue
    outgoing.add(matches[0].id)
    addNote(matches[0], '链接到')
  }
  for (const other of index.backlinks.get(note.id) ?? []) addNote(other, '反向链接')

  for (const use of usesOf(p, note)) {
    // Historical versions open in NoteUses. Their block IDs may now point to different text.
    if (use.version && !use.submissionId) continue
    rows.push({
      id: (use.submissionId ? 'sent:' + use.submissionId : 'draft:' + use.draftId) + ':' + use.block.id,
      group: '稿件引用',
      title: use.title,
      detail: '第 ' + (use.index + 1) + ' 段 · ' + use.status,
      target: { hit: location(use) },
    })
  }
  for (const item of p.papers)
    for (const field of keys) {
      if (item.checks?.[field]?.noteId !== note.id) continue
      const matrixCell = { paperId: item.id, field }
      rows.push({
        id: 'matrix:' + item.id + ':' + field,
        group: '文献对比',
        title: item.title,
        detail: columns[field] + ' · ' + shortTopic(item[field]),
        target: { hit: { tab: 'matrix', title: item.title, category: '文献对比', matrixCell } },
      })
    }
  for (const map of p.mindMaps ?? [])
    for (const node of map.nodes)
      if (node.noteId === note.id) rows.push(nodeRow(map, node, '思维导图', shortTopic(map.nodes[0].topic)))
  return { rows, empty: '当前笔记暂无关联' }
}

function submissions(p: Project, mode: 'checklist' | 'comments'): PanelContent {
  if (!p.submissions.length) return { rows: [], empty: '暂无投稿记录' }
  const labels = projectNames(
    p.submissions.map((s) => ({ id: s.id, name: s.venue + ' · 第 ' + (s.round ?? 1) + ' 轮' })),
  )
  const current = p.submissions.find((s) => s.id === p.review?.submissionId)
  const entries = current ? [current, ...p.submissions.filter((s) => s !== current)] : p.submissions
  const rows: PanelRow[] = []
  for (const entry of entries) {
    const group = labels.get(entry.id)! + (archived(p, entry.id) ? ' · 已归档' : '')
    if (mode === 'checklist') {
      const review = entry === current ? p.review : { submissionId: entry.id }
      for (const item of checklist(entry)) {
        const title = shortTopic(item.label)
        rows.push({
          id: 'check:' + entry.id + ':' + item.id,
          group,
          title,
          detail: item.done ? '已完成' : '待核对',
          target: { hit: { tab: 'submission', title, category: '投稿清单', review, checkItemId: item.id } },
        })
      }
    } else {
      for (const [i, comment] of entry.comments.entries()) {
        const review = { submissionId: entry.id, commentId: comment.id }
        const title = shortTopic(comment.text) || '审稿意见 ' + (i + 1)
        rows.push({
          id: 'comment:' + entry.id + ':' + comment.id,
          group,
          title,
          detail: '意见 ' + (i + 1) + ' · ' + (comment.resolved ? '已处理' : '待回复'),
          target: { hit: { tab: 'submission', title, category: '审稿意见', review } },
        })
      }
    }
  }
  return { rows, empty: mode === 'checklist' ? '暂无投稿清单项' : '暂无审稿意见' }
}

function mindMap(p: Project, mode: 'branches' | 'tasks'): PanelContent {
  const map = p.mindMaps?.find((m) => m.id === p.mindMapId) ?? p.mindMaps?.[0]
  if (!map?.nodes.length) return { rows: [], empty: '暂无思维导图' }
  const rows: PanelRow[] = []
  const done: PanelRow[] = []
  const path: string[] = []
  for (const { node, depth } of orderedMindNodes(map)) {
    path[depth] = shortTopic(node.topic)
    const parent = depth > 1 ? path[depth - 1] : undefined
    if (mode === 'tasks') {
      const task = node.content?.task
      if (!task) continue
      const detail = [task.date, parent].filter(Boolean).join(' · ')
      const row = nodeRow(map, node, task.done ? '已完成' : '待办', detail)
      if (task.done) done.push(row)
      else rows.push(row)
    } else if (depth) {
      const text = node.branch?.summary || node.content?.note
      rows.push(nodeRow(map, node, undefined, parent ? '上级 · ' + parent : text && shortTopic(text)))
    }
  }
  return { rows: rows.concat(done), empty: mode === 'tasks' ? '当前导图暂无任务' : '当前导图暂无分支' }
}

export function writingPanel(p: Project, mode: WritingMode): PanelContent {
  if (mode === 'outline') return outline(p)
  if (mode === 'links') return links(p)
  if (mode === 'checklist' || mode === 'comments') return submissions(p, mode)
  return mindMap(p, mode)
}
