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
import {
  canAttach,
  canAddFigure,
  additionalCitations,
  batchIssue,
  insertIssue,
  insertLinks,
} from './insertSources'
import { runChoice } from './runCitations'
import { answerLinks, checkAnswerEvidence, type AnswerEvidence } from './answerEvidence'
import { markProposal } from './history'
export type InsertItem = {
  annotation?: Block['annotation']
  image?: Attachment
  text: string
  web?: WebExcerpt
  source?: Source
  extraSources?: Source[]
  noteId?: string
  runId?: string
  // Local to the open preview. Edited paragraph text can differ from the original.
  noteVersion?: string
  runVersion?: string
  figure?: boolean
  label?: string
}
export type Insert = Omit<InsertItem, 'runId' | 'label'> & {
  projectId?: string
  fromAnswer?: boolean
  answerEvidence?: AnswerEvidence
  attachTo?: Block
  items?: InsertItem[]
  run?: Run
  proposalId?: string
  draftId?: string
  target?: string
  baseline?: string
  reviewedText?: string
}

export function readyForDraft(p: Project, items: InsertItem[], draft = currentDraft(p)) {
  return items.length > 0 && items.every((item) => !!item.text.trim() && !insertIssue(p, item, draft))
}
export function applyInsert(p: Project, insert: Insert, after: string): boolean {
  if (insert.projectId && insert.projectId !== p.id) return false
  const d = insert.draftId ? p.drafts.find((d) => d.id === insert.draftId) : currentDraft(p)
  if (!d) return false
  const at = d.blocks.findIndex((b) => b.id === after)
  const answer = checkAnswerEvidence(p, d, insert)
  if (answer?.issue || batchIssue(insert)) return false
  if (insert.attachTo) {
    if (!canAttach(insert) || insert.attachTo.id !== after || insertIssue(p, insert, d)) return false
    if (insert.run) {
      if (!insert.draftId || insert.projectId !== p.id) return false
      return replaceCitations(p, d, insert.attachTo, insert.attachTo.extraSources ?? [], {
        add: [runChoice(insert.run)],
        remove: [],
      })
    }
    const additions = additionalCitations(insert.attachTo, insert)
    if (!additions.length) return false
    return replaceCitations(p, d, insert.attachTo, [...(insert.attachTo.extraSources ?? []), ...additions])
  }
  const items = insert.items ?? [{ ...insert, runId: insert.run?.id }]
  if (at < 0 || !readyForDraft(p, items, d)) return false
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
  const blocks = items.map((item) => {
    const { text, runId, noteId, figure, image } = item
    return {
      ...newBlock(text.trim()),
      ...(image && { image: structuredClone(image) }),
      runId,
      noteId,
      ...(noteId && { noteAt: p.notes.find((n) => n.id === noteId)?.modified }),
      figure: !!image || !!(figure && canAddFigure(item)),
      ...(answer?.selected ? answerLinks(answer.selected) : insertLinks(p, item)),
    }
  })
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
    !first.annotation &&
    !first.runId &&
    !first.runIds?.length &&
    !first.web &&
    !first.extraSources?.length &&
    !first.source
  )
    return d.blocks.pop()
}
