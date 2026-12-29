import { newBlock, newDraft, type Draft, type Project } from '../../shared/model'
import { snapshot, takePlaceholder } from '../writing/shared'
import { findings, type Finding } from './surveyFindings'
import { surveyRows, surveySignature } from './surveyUsage'

export type SurveyPlacement = {
  projectId: string
  baseline?: string
  section?: string
  heading?: string
  keys: string[]
  approved: Map<string, string>
}
export function surveyBaseline(draft: Draft) {
  return JSON.stringify([draft.id, draft.title, draft.modified, draft.blocks])
}

export function sectionEnd(draft: Draft, section?: string) {
  if (!section) return draft.blocks.length
  const start = draft.blocks.findIndex((b) => b.id === section && b.section)
  if (start < 0) return -1
  for (let i = start + 1; i < draft.blocks.length; i++) if (draft.blocks[i].section) return i
  return draft.blocks.length
}

// Compare the entire preview and target again in one project edit. An existing
// passage is never replaced, even when the same matrix cell was revised.
export function writeSurvey(
  project: Project,
  preview: Finding[],
  target: string,
  title: string,
  placement?: SurveyPlacement,
) {
  if (!preview.length || JSON.stringify(findings(project)) !== JSON.stringify(preview)) return false
  const create = target === 'new'
  const existing = create ? undefined : project.drafts.find((d) => d.id === target)
  if (!create && !existing) return false
  if (
    placement &&
    (placement.projectId !== project.id ||
      (existing ? surveyBaseline(existing) : undefined) !== placement.baseline)
  )
    return false
  const { section, heading } = placement ?? {}
  if ((section && (create || heading !== undefined)) || (heading !== undefined && !heading.trim()))
    return false
  const index = existing ? sectionEnd(existing, section) : 0
  if (index < 0) return false
  const rows = surveyRows(preview, existing)
  const checked = placement ? new Set(placement.keys) : undefined
  const chosen = rows.filter((item) => (checked ? checked.has(item.key) : !item.uses.length))
  if (
    !chosen.length ||
    (placement && chosen.length !== placement.keys.length) ||
    new Set(chosen.map((r) => r.key)).size !== chosen.length
  )
    return false
  if (
    chosen.some(
      (row) =>
        !row.finding.text.trim() ||
        row.duplicate ||
        (row.uses.length && placement?.approved.get(row.key) !== surveySignature(row)),
    )
  )
    return false

  const blocks = chosen.map(({ finding: { paperId, field, text, source, noteId } }) => ({
    ...newBlock(text.trim()),
    surveyText: text.trim(),
    source: structuredClone(source),
    noteId,
    matrixCell: { paperId, field },
  }))
  const inserted = heading ? [newBlock(heading.trim(), true), ...blocks] : blocks
  const draft = existing ?? newDraft(title.trim() || '文献综述')
  if (create) {
    draft.blocks = []
    project.drafts.unshift(draft)
  } else snapshot(draft, project)
  project.draftId = draft.id
  const replaced = takePlaceholder(draft)
  const at = replaced ? 0 : index
  const after = draft.blocks[at - 1]?.id ?? ''
  draft.blocks.splice(at, 0, ...inserted)
  const batch = inserted.map(({ id, text }) => ({ id, text }))
  draft.lastInsert = { ...batch[0], after, batch, replaced }
  draft.cursor = { blockId: blocks[0].id, offset: 0 }
  project.scrolls.write = 0
  return true
}
