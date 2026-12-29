import { blockSources, type Block, type Project, type Source } from '../../shared/model'
import { traceAnnotation } from '../annotations/trace'
import { anchorKey } from '../reader/annotations'
import type { Insert, InsertItem } from './insert'

function distinctSources(item: InsertItem, existing: Source[] = []) {
  const seen = new Set(existing.map(anchorKey))
  return blockSources(item).filter((s) => {
    const key = anchorKey(s)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function insertEvidence(project: Project, item: InsertItem) {
  const sources = distinctSources(item)
  // A legacy web note can supply its own excerpt. Never borrow it for PDF, figure or experiment inserts.
  const implicit = !sources.length && !item.image && !item.runId && item.noteId
  const web = item.web ?? (implicit ? project.notes.find((n) => n.id === item.noteId)?.web : undefined)
  return { sources, web, runs: [] }
}

export function insertLinks(project: Project, item: InsertItem): Partial<Block> {
  const { web, sources } = insertEvidence(project, item)
  const links: Partial<Block> = {}
  // Web citations own the primary slot. Never promote a supplementary anchor into a figure.
  if (web) links.web = structuredClone(web)
  else if (item.source) links.source = structuredClone(sources.shift()!)
  if (sources.length) links.extraSources = structuredClone(sources)
  if (links.source && item.annotation) links.annotation = structuredClone(item.annotation)
  if (links.source && item.noteId && !links.annotation) {
    const note = project.notes.find((n) => n.id === item.noteId)
    if (note?.annotation && note.source && anchorKey(note.source) === anchorKey(links.source))
      links.annotation = structuredClone(note.annotation)
  }
  return links
}

export function canAddFigure(item: InsertItem) {
  return !!(item.source?.rect && !item.source.textRegion && !item.web && !item.image)
}
export function previewFigure(item: InsertItem) {
  return canAddFigure(item) && (item.figure ?? distinctSources(item).length === 1)
}

export function batchIssue(insert: Insert) {
  if (
    insert.items &&
    (insert.annotation ||
      insert.source ||
      insert.extraSources?.length ||
      insert.web ||
      insert.image ||
      insert.noteId ||
      insert.run ||
      insert.proposalId)
  )
    return '批量插入时须逐段指定出处，请重新选择。'
  return ''
}

export function canAttach(insert: Insert) {
  if (insert.items || insert.image || insert.answerEvidence || insert.proposalId || insert.web) return false
  const pdf = !!(insert.source || insert.extraSources?.length)
  return insert.run ? !pdf && !insert.noteId : pdf
}

export function additionalCitations(block: Block, item: InsertItem) {
  return distinctSources(item, blockSources(block))
}

export function insertIssue(p: Project, item: InsertItem) {
  const { sources, web } = insertEvidence(p, item)
  if (sources.some((s) => !Number.isSafeInteger(s.page) || s.page < 1)) return '引用页码无效，请重新选择。'
  if (sources.some((s) => !p.papers.some((paper) => paper.id === s.paperId)))
    return '文献已移除，请恢复文献或重新选择。'
  if (web && p.papers.some((paper) => paper.id === web.id)) return '网页与文献的出处冲突，请重新选择。'
  if (
    (item.noteId && !p.notes.some((n) => n.id === item.noteId)) ||
    (item.runId && !p.runs.some((r) => r.id === item.runId))
  )
    return '关联资料已移除，请重新选择。'
  if (
    item.annotation &&
    (item.web || item.noteId || item.image || traceAnnotation(p, item)?.status !== 'same')
  )
    return '标注已变化，请重新选择。'
  const image = item.image
  if (
    image &&
    (sources.length ||
      web ||
      image.kind !== 'png' ||
      !p.runs
        .find((run) => run.id === item.runId)
        ?.attachments?.some((a) => a.kind === 'png' && a.id === image.id && a.size === image.size))
  )
    return '实验插图已变化，请重新选择。'
  return ''
}
