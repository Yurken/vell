import type { Project, Paper, Source } from '../../shared/model'
import type { Entry } from './records'
import { keys, effectiveSelection, type Column } from './shared'
import { saveParagraph, validEvidence } from './reviewHistory'

export type Finding = { paperId: string; field: Column; text: string; source: Source; noteId?: string }
export function reviewed(paper: Paper, field: Column) {
  const source = paper.evidence?.[field]
  return !!(
    paper.screening?.status !== 'excluded' &&
    validEvidence(paper.id, source) &&
    paper[field].trim() &&
    paper.checks?.[field]?.checked
  )
}

export function reviewProgress(items: Entry[]) {
  const progress = {
    full: 0,
    abstract: 0,
    metadata: 0,
    verified: 0,
    pending: [] as { paper: Paper; field: Column }[],
  }
  for (const paper of items) {
    if (paper.screening?.status === 'excluded') continue
    if (!('fileName' in paper)) {
      if (paper.abstract.trim()) progress.abstract++
      else progress.metadata++
      continue
    }
    progress.full++
    for (const field of keys) {
      if (reviewed(paper, field)) progress.verified++
      else if (paper[field].trim()) progress.pending.push({ paper, field })
    }
  }
  return progress
}

export function findings(project: Pick<Project, 'papers' | 'candidates' | 'comparisonIds'>) {
  const selected = effectiveSelection(project)
  const rows: Finding[] = []
  for (const paper of project.papers) {
    if (selected.size && !selected.has(paper.id)) continue
    for (const field of keys) {
      const check = paper.checks?.[field]
      const source = paper.evidence?.[field]
      if (!source || !check?.selected || !reviewed(paper, field)) continue
      rows.push({
        paperId: paper.id,
        field,
        text: check.paragraph ?? paper[field],
        source: structuredClone(source),
        noteId: check.noteId,
      })
    }
  }
  return rows
}

export function updateReview(
  project: Project,
  paperId: string,
  field: Column,
  updates: { selected?: boolean; paragraph?: string },
  checkpoint = true,
) {
  const paper = project.papers.find((item) => item.id === paperId)
  const cell = paper?.checks?.[field]
  if (!cell || !paper || !reviewed(paper, field)) return
  if ('paragraph' in updates) saveParagraph(paper, field, updates.paragraph, checkpoint)
  if (updates.selected !== undefined) cell.selected = updates.selected
}
