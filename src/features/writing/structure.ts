import {
  blockSources,
  currentDraft,
  newBlock,
  type Block,
  type Draft,
  type Project,
} from '../../shared/model'
import { anchorKey } from '../reader/annotations'

export type StructureAction = 'split' | 'merge' | 'up' | 'down' | 'heading' | 'sectionUp' | 'sectionDown'

type Cursor = NonNullable<Draft['cursor']>
type Change = { from: number; end: number; blocks: Block[]; cursor: Cursor }
type Result = { error?: string; cursor?: Cursor }

function split(block: Block, i: number, offset: number): Change | string {
  const { text } = block
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) return '光标位置已变化，请重新定位。'
  if (/[\uD800-\uDBFF]/.test(text.charAt(offset - 1)) && /[\uDC00-\uDFFF]/.test(text.charAt(offset)))
    return '请将光标移到完整字符的前后。'
  const middle = offset > 0 && offset < text.length
  if (middle && block.figure) return '附图段落只能在段首或段尾拆分。'
  // At either edge the existing id, figure and citations stay on the original
  // paragraph. In the middle each half needs its own editable provenance.
  const next = newBlock()
  const blocks = middle
    ? [
        { ...block, text: text.slice(0, offset) },
        { ...structuredClone(block), id: next.id, text: text.slice(offset), section: false, tex: undefined },
      ]
    : offset === 0 && text
      ? [next, block]
      : [block, next]
  return { from: i, end: i + 1, blocks, cursor: { blockId: next.id, offset: 0 } }
}

function merge(project: Project, draft: Draft, i: number): Change | string {
  if (i === 0) return '前面没有可合并的段落。'
  const left = draft.blocks[i - 1],
    right = draft.blocks[i]
  if (left.section || right.section) return '请先将章节标题改为正文。'
  if (left.figure || right.figure) return '附图段落不能合并。'
  if (
    project.submissions.some((s) => s.draftId === draft.id && s.comments.some((c) => c.blockId === right.id))
  )
    return '本段关联了审稿意见，请先调整意见中的段落。'
  if (
    project.messages.some(
      ({ proposal, passage, busy }) =>
        (proposal?.draftId === draft.id && proposal.target === right.id && proposal.status === 'pending') ||
        (busy && passage?.draftId === draft.id && passage.blockId === right.id),
    )
  )
    return '请先处理 Vell 对本段的修改建议。'
  if (left.noteId && right.noteId && left.noteId !== right.noteId) return '两段关联了不同笔记，无法合并。'
  if (left.runId && right.runId && left.runId !== right.runId) return '两段关联了不同实验，无法合并。'
  if (left.metricSummary || right.metricSummary) {
    if (left.metricSummary && right.metricSummary) {
      if (JSON.stringify(left.metricSummary) !== JSON.stringify(right.metricSummary))
        return '两段的指标汇总不同，请保留为独立段落。'
    } else {
      const other = left.metricSummary ? right : left
      if (other.runId || other.runIds?.length) return '指标汇总与其他实验记录不能合并。'
    }
  }
  if (left.annotation || right.annotation) {
    if (
      left.annotation &&
      right.annotation &&
      JSON.stringify(left.annotation) !== JSON.stringify(right.annotation)
    )
      return '两段采用的标注不同，请保留为独立段落。'
    if (
      left.web ||
      right.web ||
      (right.annotation && left.source && right.source && anchorKey(left.source) !== anchorKey(right.source))
    )
      return '合并会改变标注出处，请保留为独立段落。'
  }
  const a = left.matrixCell,
    b = right.matrixCell
  if (a && b && (a.paperId !== b.paperId || a.field !== b.field))
    return '两段关联了不同的文献对比项，无法合并。'
  const x = left.web,
    y = right.web
  if (x && y && (Object.keys(x) as (keyof typeof x)[]).some((k) => x[k] !== y[k]))
    return '两段的网页摘录不同，无法合并。'

  const joined = { ...left, text: left.text + right.text }
  if (y) joined.web = y
  if (right.annotation) joined.annotation = right.annotation
  if (b) joined.matrixCell = b
  if (right.noteId && !left.noteId) {
    joined.noteId = right.noteId
    joined.noteAt = right.noteAt
  }
  if (right.noteId && left.noteId && left.noteAt !== right.noteAt) delete joined.noteAt
  if (right.runId) joined.runId = right.runId
  if (right.metricSummary) joined.metricSummary = right.metricSummary
  if (right.runIds?.length) joined.runIds = [...new Set([...(left.runIds ?? []), ...right.runIds])]
  if (right.referenceIds?.length)
    joined.referenceIds = [...new Set([...(left.referenceIds ?? []), ...right.referenceIds])]

  // Keep separate selections on a single page. When a web excerpt occupies
  // the primary slot, every PDF selection remains available as an extra.
  const seen = new Set<string>()
  const sources = [...blockSources(left), ...blockSources(right)].filter((s) => {
    const key = anchorKey(s) + !!s.textRegion
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  delete joined.source
  delete joined.extraSources
  if (!joined.web && (left.source || right.source)) joined.source = sources.shift()
  if (sources.length) joined.extraSources = sources
  // Matrix navigation follows the primary PDF anchor. A different selection
  // on the same page would silently send the user to the wrong evidence.
  for (const block of [left, right]) {
    if (
      block.matrixCell &&
      block.source &&
      (!joined.source || anchorKey(block.source) !== anchorKey(joined.source))
    )
      return '合并会改变文献对比项的原文，请保留两段。'
  }
  return { from: i - 1, end: i + 1, blocks: [joined], cursor: { blockId: left.id, offset: left.text.length } }
}

function plan(
  project: Project,
  draft: Draft,
  i: number,
  kind: StructureAction,
  offset?: number,
): Change | string {
  const blocks = draft.blocks,
    block = blocks[i]
  const saved = draft.cursor?.blockId === block.id ? draft.cursor.offset : undefined
  if (kind === 'split') return split(block, i, offset ?? saved ?? block.text.length)
  if (kind === 'merge') return merge(project, draft, i)
  const at = offset ?? saved ?? 0
  const cursor = {
    blockId: block.id,
    offset: Number.isInteger(at) ? Math.max(0, Math.min(at, block.text.length)) : 0,
  }
  if (kind === 'heading') {
    if (block.figure) return '附图段落不能改为标题。'
    if (
      !block.section &&
      (block.source ||
        block.referenceIds?.length ||
        block.extraSources?.length ||
        block.web ||
        block.matrixCell ||
        block.noteId ||
        block.annotation ||
        block.runId ||
        block.runIds?.length)
    )
      return '含引用或关联资料的段落不能改为标题。'
    return { from: i, end: i + 1, blocks: [{ ...block, section: !block.section, tex: undefined }], cursor }
  }
  if (kind === 'up' || kind === 'down') {
    const first = kind === 'up' ? i - 1 : i
    if (first < 0) return '已是第一段。'
    if (first + 1 >= blocks.length) return '已是最后一段。'
    return { from: first, end: first + 2, blocks: [blocks[first + 1], blocks[first]], cursor }
  }
  // Leave the preamble in place and exchange exactly two neighboring sections.
  const headings = blocks.flatMap((b, index) => (b.section ? [index] : []))
  const section = headings.findLastIndex((start) => start <= i)
  if (section === -1) return '请选择一个章节。'
  const first = kind === 'sectionUp' ? section - 1 : section
  if (first < 0) return '已是第一章。'
  if (first + 1 >= headings.length) return '已是最后一章。'
  const from = headings[first],
    middle = headings[first + 1],
    end = headings[first + 2] ?? blocks.length
  return { from, end, blocks: [...blocks.slice(middle, end), ...blocks.slice(from, middle)], cursor }
}

export function restructure(
  project: Project,
  blockId: string,
  kind: StructureAction,
  offset?: number,
): Result {
  const draft = currentDraft(project)
  const i = draft?.blocks.findIndex((b) => b.id === blockId) ?? -1
  if (i < 0) return { error: '未找到该段落，请重新选择。' }
  const change = plan(project, draft, i, kind, offset)
  if (typeof change === 'string') return { error: change }
  const { from, end, blocks, cursor } = change
  const affected = new Set(draft.blocks.slice(from, end).map((b) => b.id))
  const { lastInsert, lastRewrite } = draft
  if (
    lastInsert &&
    (affected.has(lastInsert.id) ||
      affected.has(lastInsert.after) ||
      lastInsert.batch?.some((b) => affected.has(b.id)) ||
      (lastInsert.replaced && affected.has(lastInsert.replaced.id)))
  )
    delete draft.lastInsert
  if (lastRewrite && (affected.has(lastRewrite.before.id) || affected.has(lastRewrite.after.id)))
    delete draft.lastRewrite
  draft.blocks = [...draft.blocks.slice(0, from), ...blocks, ...draft.blocks.slice(end)]
  draft.cursor = cursor
  return { cursor }
}
