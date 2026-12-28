import { blockSources, type Block, type Draft, type Project, type Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'

export function citationIssue(block: Block | undefined, source: Source) {
  if (!block || block.section || !block.text.trim()) return '请选择已有正文的段落。'
  if (blockSources(block).some((s) => anchorKey(s) === anchorKey(source))) return '本段已引用这处原文。'
  return ''
}

export function replaceCitations(project: Project, draft: Draft, baseline: Block, next: Source[]) {
  const target = draft.blocks.find((b) => b.id === baseline.id)
  if (!target || target.section || !target.text.trim() || JSON.stringify(target) !== JSON.stringify(baseline))
    return false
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
  if (JSON.stringify(target.extraSources ?? []) === JSON.stringify(next)) return false
  const before = structuredClone(target)
  if (next.length) target.extraSources = structuredClone(next)
  else delete target.extraSources
  draft.lastRewrite = { before, after: structuredClone(target) }
  if (draft.lastInsert?.id === target.id || draft.lastInsert?.batch?.some((x) => x.id === target.id))
    delete draft.lastInsert
  draft.cursor = {
    blockId: target.id,
    offset: draft.cursor?.blockId === target.id ? draft.cursor.offset : target.text.length,
  }
  project.draftId = draft.id
  return true
}
