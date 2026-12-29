import { blockSources, type Block, type Draft, type Project, type Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { canCite } from './figureRules'
import { resolveRunLinks, type RunChanges } from './runCitations'

export function citationIssue(block: Block | undefined, source: Source) {
  if (!canCite(block)) return '请选择已有正文的段落。'
  if (blockSources(block).some((s) => anchorKey(s) === anchorKey(source))) return '本段已引用这处原文。'
  return ''
}

function validSources(project: Project, target: Block, next: Source[]) {
  const available = new Set(project.papers.map((x) => x.id))
  const existing = new Set(target.extraSources?.map(anchorKey))
  const seen = new Set(target.source ? [anchorKey(target.source)] : [])
  for (const source of next) {
    const key = anchorKey(source)
    if (
      seen.has(key) ||
      !Number.isSafeInteger(source.page) ||
      source.page < 1 ||
      (!available.has(source.paperId) && !existing.has(key))
    )
      return false
    seen.add(key)
  }
  return true
}

export function replaceCitations(
  project: Project,
  draft: Draft,
  baseline: Block,
  next: Source[],
  runs?: RunChanges,
  removeBooks: string[] = [],
) {
  const target = draft.blocks.find((b) => b.id === baseline.id)
  if (
    !project.drafts.includes(draft) ||
    !canCite(target) ||
    JSON.stringify(target) !== JSON.stringify(baseline)
  )
    return false
  const update =
    runs && (runs.add.length || runs.remove.length)
      ? resolveRunLinks(project, draft, target, runs)
      : undefined
  if (update?.issue) return false
  const edited = JSON.stringify(target.extraSources ?? []) !== JSON.stringify(next)
  if (edited ? !validSources(project, target, next) : !update && !removeBooks.length) return false
  if (removeBooks.some((id) => !target.referenceIds?.includes(id))) return false
  const before = structuredClone(target)
  if (removeBooks.length && target.referenceIds) {
    target.referenceIds = target.referenceIds.filter((id) => !removeBooks.includes(id))
    if (!target.referenceIds.length) delete target.referenceIds
  }
  if (edited) {
    if (next.length) target.extraSources = structuredClone(next)
    else delete target.extraSources
  }
  if (update?.links) {
    delete target.runId
    delete target.runIds
    Object.assign(target, update.links)
  }
  draft.lastRewrite = { before, after: structuredClone(target) }
  if (draft.lastInsert?.id === target.id || draft.lastInsert?.batch?.some((x) => x.id === target.id))
    delete draft.lastInsert
  draft.cursor = {
    blockId: target.id,
    offset: draft.cursor?.blockId === target.id ? draft.cursor.offset : target.text.length,
  }
  // The experiment handoff navigates after committing, so history still sees the previous draft.
  if (!runs) project.draftId = draft.id
  return true
}
