import { currentDraft, newBlock, newDraft, type Project, type Paper, type Source } from '../../shared/model'
import { snapshot, takePlaceholder } from '../writing/shared'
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

// Re-check the preview and its target before a single workspace edit. Never
// replace a user's edited paragraph when a survey is generated a second time.
export function writeSurvey(project: Project, preview: Finding[], target: string, title: string) {
  if (
    !preview.length ||
    preview.some((row) => !row.text.trim()) ||
    JSON.stringify(findings(project)) !== JSON.stringify(preview)
  )
    return false
  const create = target === 'new'
  if (!create && target !== project.draftId) return false
  const draft = create ? newDraft(title.trim() || '文献综述') : currentDraft(project)
  const blocks = preview.map((row) => ({
    ...newBlock(row.text.trim()),
    source: structuredClone(row.source),
    noteId: row.noteId,
    matrixCell: { paperId: row.paperId, field: row.field },
  }))
  if (create) {
    draft.blocks = []
    project.drafts.unshift(draft)
    project.draftId = draft.id
  } else snapshot(draft, project)
  const replaced = takePlaceholder(draft)
  const after = draft.blocks.at(-1)?.id ?? ''
  draft.blocks.push(...blocks)
  const batch = blocks.map(({ id, text }) => ({ id, text }))
  draft.lastInsert = { ...batch[0], after, batch, replaced }
  draft.cursor = { blockId: blocks[0].id, offset: 0 }
  project.scrolls.write = 0
  return true
}
