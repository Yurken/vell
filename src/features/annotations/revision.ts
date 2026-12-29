import type { AnnotationLink, Block, Note, Project } from '../../shared/model'
import { anchorAll, indexNotes } from '../notes/links'
import { changeText, saveVersion } from '../notes/history'
import { snapshot } from '../writing/shared'
import { traceAnnotation, type AnnotationTrace } from './trace'

export type Destination = { noteId?: string; draftId?: string; blockId?: string }
export type Revision = {
  projectId: string
  destination: Destination
  original: string
  adopted: string
  latest: string
  page: number
  proof: string
}

export const statusText: Record<AnnotationTrace['status'], string> = {
  same: '已核对',
  changed: '标注已更新',
  missing: '标注已移除',
  moved: '标注位置或原句已变更',
  partial: '标注片段已变更',
}

function only<T extends { id: string }>(items: T[], id?: string) {
  if (!id) return
  const matches = items.filter((item) => item.id === id)
  if (matches.length === 1) return matches[0]
}

function target(project: Project, { noteId, draftId, blockId }: Destination) {
  if (noteId) {
    const note = only(project.notes, noteId)
    if (note && !draftId && !blockId) return { record: note, note }
  } else {
    const draft = only(project.drafts, draftId)
    const block = draft && only(draft.blocks, blockId)
    if (block && draft && !block.section) return { record: block, draft, block }
  }
}

function signature(record: Note | Block) {
  if ('modified' in record) {
    const { id, modified, text, annotation, source, wikiTargets, ambiguousLinks } = record
    return JSON.stringify([id, modified, text, annotation, source, wikiTargets, ambiguousLinks])
  }
  return JSON.stringify(record)
}

export function reviewTarget(project: Project, destination: Destination): Revision | undefined {
  const record = target(project, destination)?.record
  if (!record?.source || !record.annotation) return
  const trace = traceAnnotation(project, record)
  if (trace?.status !== 'changed' || !trace.text?.trim()) return
  const { noteId, draftId, blockId } = destination
  return {
    projectId: project.id,
    destination: { noteId, draftId, blockId },
    original: record.text,
    adopted: record.annotation.text,
    latest: trace.text,
    page: record.source.page,
    proof: signature(record),
  }
}

// Compare against the exact adoption and the live mark again inside the write.
// Retaining hand-edited wording is an explicit review decision as well.
export function applyRevision(project: Project, review: Revision, text: string): string | undefined {
  const { destination, latest, original, proof } = review
  const now = reviewTarget(project, destination)
  const item = target(project, destination)
  if (
    project.id !== review.projectId ||
    !now ||
    !item?.record.annotation ||
    now.latest !== latest ||
    now.proof !== proof ||
    now.original !== original ||
    now.adopted !== review.adopted
  )
    return '标注或引用内容已变化，请重新核对。'
  if (!text.trim() && text !== original) return '修订内容不能为空。'
  const annotation: AnnotationLink = { ...item.record.annotation, text: latest }
  if (item.note) {
    const note = item.note
    const index = indexNotes(project.notes)
    anchorAll(project.notes, index)
    saveVersion(note, '标注核对前')
    changeText(project, note.id, text, index, false)
    note.annotation = annotation
    return
  }
  const { block, draft } = item
  const before = structuredClone(block)
  snapshot(draft, project)
  draft.versions[0].label = '标注核对前'
  block.annotation = annotation
  block.text = text
  draft.lastRewrite = { before, after: structuredClone(block) }
  if (draft.lastInsert?.id === block.id || draft.lastInsert?.batch?.some((row) => row.id === block.id))
    delete draft.lastInsert
  if (draft.cursor?.blockId === block.id && original !== text)
    draft.cursor = { blockId: block.id, offset: Math.min(draft.cursor.offset, text.length) }
}
