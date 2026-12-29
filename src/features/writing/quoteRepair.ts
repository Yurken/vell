import {
  blockSources,
  type Block,
  type Draft,
  type Paper,
  type Project,
  type Source,
} from '../../shared/model'
import { sourceAt } from '../reader/shared'
import { canCite } from './figureRules'

type Page = Pick<Source, 'paperId' | 'page'>
const bare = (s: Partial<Source>) => !s.rect && !s.textRegion && !s.quote?.trim()

export function quoteSlot(paper: Paper | undefined, block: Block | undefined, source: Page) {
  const { paperId, page } = source
  if (!bare(source) || !Number.isSafeInteger(page) || page < 1 || !/^[0-9a-f]{64}$/.test(paperId)) return
  if (!paper || paper.id !== paperId || !Number.isSafeInteger(paper.size) || paper.size <= 0) return
  if (!canCite(block)) return
  const matches = (s: Source) => s.paperId === paperId && s.page === page && bare(s)
  // The editor can identify a particular empty citation, whereas the audit
  // groups all anchors on a page and only carries its paper and page.
  const specific = block.extraSources?.findIndex((s) => s === source) ?? -1
  if (specific >= 0) return specific
  if (block.source && matches(block.source)) return 'primary' as const
  const slot = block.extraSources?.findIndex(matches)
  return slot === -1 ? undefined : slot
}

export function quoteRepairTarget(project: Project, draft: Draft, blockId: string, source: Page) {
  const { paperId, page } = source
  const paper = project.papers.find((p) => p.id === paperId)
  const block = draft.blocks.find((b) => b.id === blockId)
  const slot = quoteSlot(paper, block, source)
  if (!paper || !block || slot === undefined || !project.drafts.includes(draft)) return
  const title = draft.frozenPapers?.find((p) => p.id === paperId)?.title || paper.title
  return {
    paper,
    target: {
      projectId: project.id,
      activeDraftId: project.draftId,
      draftId: draft.id,
      blockId,
      paperId,
      page,
      size: paper.size,
      title,
      slot,
      baseline: structuredClone(block),
    },
  }
}

export type QuoteTarget = NonNullable<ReturnType<typeof quoteRepairTarget>>['target']

export function quoteSelectionIssue(target: QuoteTarget, text: string, selected: Source) {
  const { start, end } = selected
  if (
    start === undefined ||
    end === undefined ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end <= start ||
    end > text.length ||
    selected.paperId !== target.paperId ||
    selected.page !== target.page ||
    selected.rect ||
    selected.textRegion
  )
    return '请重新选择本页原句。'
  const exact = sourceAt(target.paperId, target.page, text, { start, end })
  if (
    !exact ||
    exact.quote !== selected.quote ||
    exact.start !== start ||
    exact.end !== end ||
    /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(exact.quote)
  )
    return '请重新选择本页原句。'
  if (exact.quote.length > 12000) return '请选择不超过 12,000 字符的原句。'
  const duplicate = blockSources(target.baseline).some(
    (s) =>
      s.paperId === target.paperId &&
      s.page === target.page &&
      s.quote === exact.quote &&
      !s.rect &&
      (s.start === undefined || s.end === undefined || (s.start === start && s.end === end)),
  )
  return duplicate ? '本段已引用这处原句。' : ''
}

export function currentQuoteTarget(project: Project, target: QuoteTarget) {
  if (project.id !== target.projectId || project.draftId !== target.activeDraftId) return
  const draft = project.drafts.find((d) => d.id === target.draftId)
  if (!draft) return
  const paper = project.papers.find((p) => p.id === target.paperId)
  const block = draft.blocks.find((b) => b.id === target.blockId)
  if (!paper || !block || paper.size !== target.size) return
  const title = draft.frozenPapers?.find((p) => p.id === paper.id)?.title || paper.title
  const anchor = target.slot === 'primary' ? block.source : block.extraSources?.[target.slot]
  if (
    !anchor ||
    anchor.paperId !== target.paperId ||
    anchor.page !== target.page ||
    quoteSlot(paper, block, anchor) !== target.slot ||
    title !== target.title ||
    JSON.stringify(block) !== JSON.stringify(target.baseline)
  )
    return
  return draft
}

export function applyQuoteRepair(project: Project, target: QuoteTarget, text: string, selected: Source) {
  const draft = currentQuoteTarget(project, target)
  if (!draft || quoteSelectionIssue(target, text, selected)) return false
  const block = draft.blocks.find((b) => b.id === target.blockId)!
  const before = structuredClone(block)
  // Replace only this anchor. Other selections on the page, including another
  // empty locator, may belong to different passages in the original manuscript.
  const source = {
    paperId: target.paperId,
    page: target.page,
    quote: selected.quote,
    start: selected.start,
    end: selected.end,
  }
  if (target.slot === 'primary') block.source = source
  else block.extraSources![target.slot] = source
  draft.lastRewrite = { before, after: structuredClone(block) }
  if (draft.lastInsert?.id === block.id || draft.lastInsert?.batch?.some((item) => item.id === block.id))
    delete draft.lastInsert
  return true
}
