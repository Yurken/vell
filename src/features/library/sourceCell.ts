import type { Note, Paper, Project, Source } from '../../shared/model'
import { effectiveSelection, keys, type Column } from './shared'
import {
  changes,
  currentCell,
  mustConfirm,
  prepareVersion,
  sameAnchor,
  saveCell,
  validEvidence,
} from './reviewHistory'
import type { CellVersion } from './types'
import { matchesNote } from './sourceNotes'

export type IncomingCell = {
  projectId: string
  field: Column
  base: CellVersion
  form: CellVersion & { source: Source }
  note?: Note
}

export function fromSource(paper: Paper, source: Source, text: string, noteId?: string) {
  const cells = new Map(keys.map((field) => [field, structuredClone(currentCell(paper, field))]))
  const field = keys.find((key) => !paper[key].trim() && !paper.evidence?.[key]) ?? keys[0]
  const form = {
    source: structuredClone(source),
    noteId,
    text: text.trim() || source.quote,
    checked: false,
    selected: false,
  }
  return { cells, field, form }
}

export function reviewIncoming(project: Project, paper: Paper, incoming: IncomingCell) {
  const { projectId, field, base, form, note } = incoming
  const next = prepareVersion(paper, base, { ...form, paragraph: base.paragraph }, form.selected)
  const live = currentCell(paper, field)
  const selected = effectiveSelection(project)
  const join = !!selected.size && !selected.has(paper.id)
  const changed = changes(base, next).length > 0
  const needsReview = mustConfirm(base, next) || (!!base.text.trim() && changed)
  const saved = note && project.notes.find((item) => item.id === note.id)
  let issue = ''
  if (
    project.id !== projectId ||
    paper.screening?.status === 'excluded' ||
    !validEvidence(paper.id, form.source)
  )
    issue = '文献或原文已不可用。'
  else if (
    !matchesNote(project.notes, form.source, form.noteId) ||
    (note &&
      (note.id !== form.noteId ||
        !saved ||
        saved.modified !== note.modified ||
        saved.text !== note.text ||
        !sameAnchor(note.source, form.source)))
  )
    issue = '笔记已变更，请重新选择。'
  else if (live.modified !== base.modified || changes(base, live).length)
    issue = '表格内容已变更，请重新打开该项。'
  return { next, needsReview, join, changed, issue }
}

export function commitIncoming(project: Project, incoming: IncomingCell, confirmed: boolean, join: boolean) {
  const paper = project.papers.find((item) => item.id === incoming.form.source.paperId)
  if (!paper || !keys.includes(incoming.field)) return false
  const review = reviewIncoming(project, paper, incoming)
  if (
    review.issue ||
    !review.next.text ||
    !review.changed ||
    (review.needsReview && !confirmed) ||
    (review.join && !join)
  )
    return false
  if (!saveCell(paper, incoming.field, review.next)) return false
  if (review.join) (project.comparisonIds ??= []).push(paper.id)
  return true
}
