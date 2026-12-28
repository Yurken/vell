import { citationIssue } from './citationEdit'
import type { AssistantMaterial, Block, Draft, Message, PassageEdit, Project } from '../../shared/model'

export type PassageRange = Pick<PassageEdit, 'blockId' | 'start' | 'end' | 'baseline'>
export type Action = PassageEdit['action']
export type EditMode = 'replace' | 'append'

export const prompts: Record<Action, string> = {
  润色: '润色第一项材料中的文字。保留术语、数据、引用及不确定性，只输出修改后的正文。',
  续写: '从第一项材料的末尾续写。沿用论证和术语，缺乏证据之处标注待核实，不补写数据或文献，只输出新增正文。',
  翻译: '在中文和英文之间翻译第一项材料。保留符号、数值和引用，只输出译文。',
}

function validRange({ baseline, start, end }: PassageRange) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > baseline.length ||
    end <= start
  )
    return false
  const text = baseline.slice(start, end)
  return !!text.trim() && !/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(text)
}

export function validSelection(selection: PassageRange | undefined, block: Block) {
  return selection &&
    block.id === selection.blockId &&
    block.text === selection.baseline &&
    validRange(selection)
    ? selection
    : undefined
}

export function contextOptions(draft: Draft, block: Block, selection?: PassageRange) {
  const index = draft.blocks.findIndex((item) => item.id === block.id)
  const candidates: AssistantMaterial[] = []
  const add = (label: string, item: Block | undefined, text = item?.text) => {
    if (item && text?.trim()) candidates.push({ label, text, source: item.source, web: item.web })
  }
  add('上一段', draft.blocks[index - 1])
  if (selection) {
    add('选区前', block, block.text.slice(0, selection.start))
    add('选区后', block, block.text.slice(selection.end))
  }
  add('下一段', draft.blocks[index + 1])
  return candidates
}

export function passageRequest(
  draft: Draft,
  block: Block,
  selection: PassageRange | undefined,
  action: Action,
  context: AssistantMaterial[],
) {
  const range = selection ?? { blockId: block.id, baseline: block.text, start: 0, end: block.text.length }
  const target: AssistantMaterial = {
    label: draft.title + (selection ? ' · 选区' : ' · 第 ' + (draft.blocks.indexOf(block) + 1) + ' 段'),
    text: block.text.slice(range.start, range.end),
    passage: { ...range, draftId: draft.id, action },
    source: block.source,
    web: block.web,
  }
  return { prompt: prompts[action], materials: [target, ...context] }
}

export function passageStatus(project: Project, passage: PassageEdit) {
  const draft = project.drafts.find((item) => item.id === passage.draftId)
  const index = draft?.blocks.findIndex((b) => b.id === passage.blockId) ?? -1
  const block = draft?.blocks[index]
  return { draft, block, index, stale: !block || !validSelection(passage, block) }
}

export function previewChange(p: PassageEdit, mode: EditMode, text: string) {
  const at = mode === 'append' ? p.end : p.start
  const after = p.baseline.slice(0, at) + text + p.baseline.slice(p.end)
  return { at, after }
}

type Approval = {
  messageId: string
  proposalId?: string
  candidate?: number
  mode: EditMode
  text: string
}

export function applyPassage(project: Project, { messageId, proposalId, mode, text, candidate }: Approval) {
  const message = project.messages.find((m) => m.id === messageId)
  const p = message?.passage
  if (!message || !p || p.applied || message.busy || message.error || !text.trim()) return
  if (proposalId && (message.proposal?.id !== proposalId || message.proposal.status !== 'pending')) return
  const { draft, block, stale } = passageStatus(project, p)
  if (stale || !block || !draft) return
  const { at, after } = previewChange(p, mode, text)
  if (after === block.text) return
  const before = structuredClone(block)
  if (candidate !== undefined) {
    const anchor = message.materialSources?.[candidate]
    if (
      block.source ||
      !anchor ||
      citationIssue(block, anchor) ||
      !project.papers.some((paper) => paper.id === anchor.paperId)
    )
      return
    if (block.image || block.web || block.extraSources?.length)
      (block.extraSources ??= []).push(structuredClone(anchor))
    else block.source = structuredClone(anchor)
  }
  block.text = after
  if (draft.lastInsert?.id === block.id || draft.lastInsert?.batch?.some((item) => item.id === block.id))
    delete draft.lastInsert
  draft.lastRewrite = { before, after: structuredClone(block), messageId, proposalId }
  draft.cursor = { blockId: block.id, offset: at + text.length }
  p.applied = true
  if (proposalId && message.proposal) message.proposal.status = 'applied'
  return { draftId: draft.id, blockId: block.id, offset: at, length: text.length }
}

export function canUndoChange(draft: Draft) {
  const prev = draft.lastRewrite
  if (!prev || prev.before.id !== prev.after.id) return false
  const target = draft.blocks.find((block) => block.id === prev.after.id)
  return !!target && JSON.stringify(target) === JSON.stringify(prev.after)
}

export function undoChange(draft: Draft, messages: Message[]) {
  const prev = draft.lastRewrite
  if (!prev || !canUndoChange(draft)) return
  const index = draft.blocks.findIndex((b) => b.id === prev.after.id)
  const message = messages.find((m) => m.id === prev.messageId)
  if (
    message?.passage &&
    message.passage.draftId === draft.id &&
    message.passage.blockId === prev.before.id
  ) {
    delete message.passage.applied
    if (message.proposal && message.proposal.id === prev.proposalId) message.proposal.status = 'pending'
  }
  draft.blocks[index] = prev.before
  draft.cursor = { blockId: prev.before.id, offset: message?.passage?.start ?? 0 }
  delete draft.lastRewrite
}

export function changedPart(before: string, after: string) {
  const a = Array.from(before)
  const b = Array.from(after)
  let start = 0,
    tail = 0
  const size = Math.min(a.length, b.length)
  while (start < size && a[start] === b[start]) start++
  while (tail < size - start && a[a.length - tail - 1] === b[b.length - tail - 1]) tail++
  return {
    prefix: a.slice(0, start).join(''),
    suffix: a.slice(a.length - tail).join(''),
    removed: a.slice(start, a.length - tail).join(''),
    added: b.slice(start, b.length - tail).join(''),
  }
}
