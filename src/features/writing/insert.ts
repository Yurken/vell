import {
  currentDraft,
  newBlock,
  type Draft,
  type Project,
  type Source,
  type Attachment,
  type Run,
  type Block,
  type WebExcerpt,
} from '../../shared/model'
import { replaceCitations } from './citationEdit'
import { runChoice } from './runCitations'
import { answerLinks, checkAnswerEvidence, type AnswerEvidence } from './answerEvidence'
import { markProposal } from './history'
export type InsertItem = {
  image?: Attachment
  text: string
  web?: WebExcerpt
  source?: Source
  noteId?: string
  runId?: string
  figure?: boolean
  label?: string
}
export type Insert = {
  projectId?: string
  fromAnswer?: boolean
  answerEvidence?: AnswerEvidence
  image?: Attachment
  attachTo?: Block
  web?: WebExcerpt
  noteId?: string
  items?: InsertItem[]
  figure?: boolean
  text: string
  source?: Source
  run?: Run
  proposalId?: string
  draftId?: string
  target?: string
  baseline?: string
  reviewedText?: string
}

export function readyForDraft(p: Project, items: InsertItem[]) {
  return (
    items.length > 0 &&
    items.every(
      (item) =>
        item.text.trim() &&
        (!item.image ||
          (!item.source &&
            !item.web &&
            item.image.kind === 'png' &&
            p.runs
              .find((run) => run.id === item.runId)
              ?.attachments?.some(
                (a) => a.kind === 'png' && a.id === item.image?.id && a.size === item.image.size,
              ))) &&
        (!item.source || p.papers.some((f) => f.id === item.source?.paperId)) &&
        (!item.noteId || p.notes.some((n) => n.id === item.noteId)) &&
        (!item.runId || p.runs.some((r) => r.id === item.runId)),
    )
  )
}
export function applyInsert(p: Project, insert: Insert, after: string): boolean {
  if (insert.projectId && insert.projectId !== p.id) return false
  const d = insert.draftId ? p.drafts.find((d) => d.id === insert.draftId) : currentDraft(p)
  if (!d) return false
  const at = d.blocks.findIndex((b) => b.id === after)
  const answer = checkAnswerEvidence(p, d, insert)
  if (answer?.issue) return false
  if (insert.attachTo) {
    if (insert.items || insert.proposalId || insert.attachTo.id !== after || insert.image) return false
    if (insert.run) {
      if (insert.source || insert.web || insert.noteId || !insert.draftId || insert.projectId !== p.id)
        return false
      return replaceCitations(p, d, insert.attachTo, insert.attachTo.extraSources ?? [], {
        add: [runChoice(insert.run)],
        remove: [],
      })
    }
    const anchor = insert.source
    if (!anchor || !p.papers.some((f) => f.id === anchor.paperId)) return false
    return replaceCitations(p, d, insert.attachTo, [...(insert.attachTo.extraSources ?? []), anchor])
  }
  const items = insert.items ?? [{ ...insert, runId: insert.run?.id }]
  if (at < 0 || !readyForDraft(p, items) || (insert.proposalId && insert.items)) return false
  if (insert.proposalId) {
    const message = p.messages.find(
      (m) =>
        m.proposal?.id === insert.proposalId &&
        (!insert.answerEvidence || m.id === insert.answerEvidence.messageId),
    )
    const proposal = message?.proposal
    if (!message || message.busy || message.error || !proposal || proposal.status !== 'pending') return false
    const stale =
      proposal.draftId !== d.id || proposal.target !== after || proposal.baseline !== d.blocks[at].text
    if (stale && insert.reviewedText !== d.blocks[at].text) return false
    markProposal(d, proposal.id)
    proposal.status = 'applied'
  }
  const blocks = items.map(({ text, source, runId, noteId, figure, web, image }) => ({
    ...(image && { image: structuredClone(image) }),
    web: !source
      ? structuredClone(web ?? (noteId ? p.notes.find((n) => n.id === noteId)?.web : undefined))
      : undefined,
    ...newBlock(text.trim()),
    source: source && structuredClone(source),
    runId,
    noteId,
    ...(noteId && { noteAt: p.notes.find((n) => n.id === noteId)?.modified }),
    figure: !!image || !!(source?.rect && !source.textRegion && figure),
    ...(answer?.selected && answerLinks(answer.selected)),
  }))
  p.draftId = d.id
  const replaced = takePlaceholder(d)
  d.blocks.splice(replaced ? 0 : at + 1, 0, ...blocks)
  const batch = blocks.map(({ id, text }) => ({ id, text }))
  const last = batch.at(-1)!
  d.lastInsert = { ...last, after, replaced, batch: batch.length > 1 ? batch : undefined }
  d.cursor = { blockId: last.id, offset: last.text.length }
  return true
}
export function undo(d: Draft) {
  const previous = d.lastInsert
  if (!previous) return
  const batch = previous.batch?.length ? previous.batch : [previous]
  if (batch.some((item) => !d.blocks.some((b) => b.id === item.id && b.text === item.text))) return
  const ids = new Set(batch.map((item) => item.id))
  d.blocks = d.blocks.filter((b) => !ids.has(b.id))
  if (previous.replaced) d.blocks.unshift(previous.replaced)
  if (!d.blocks.length) d.blocks = [newBlock()]
  const target = d.blocks.find((b) => b.id === previous.after) ?? d.blocks.at(-1)!
  d.cursor = { blockId: target.id, offset: target.text.length }
  delete d.lastInsert
}
export function takePlaceholder(d: Draft) {
  const [first] = d.blocks
  if (
    d.blocks.length === 1 &&
    first.text === '' &&
    !first.section &&
    !first.image &&
    !first.noteId &&
    !first.runId &&
    !first.runIds?.length &&
    !first.web &&
    !first.extraSources?.length &&
    !first.source
  )
    return d.blocks.pop()
}
