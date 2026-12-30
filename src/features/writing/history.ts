import type { Draft, Project, Message } from '../../shared/model'
import { currentDraft } from '../../shared/model'
import { canRestoreRuns, cleanRestoredFallback, reconcileRuns, runChecks, type RunChecks } from './runHistory'

export type Direction = 'undo' | 'redo'
type Page = Pick<
  Draft,
  | 'title'
  | 'tex'
  | 'texProject'
  | 'blocks'
  | 'cursor'
  | 'lastRewrite'
  | 'lastInsert'
  | 'frozenPapers'
  | 'frozenRuns'
>
type Flags = {
  messageId: string
  proposalId?: string
  proposal?: NonNullable<Message['proposal']>['status']
  blockId?: string
  applied?: boolean
}
type Frame = { page: Page; flags: Flags[]; runs: RunChecks }
type Input = { field: string; start: number; end: number }
type Step = { before: Frame; after: Frame; at: number; weight: number; input?: Input }
type Stack = { undo: Step[]; redo: Step[]; size: number }
const key = (p: Project, id: string) => JSON.stringify([p.id, id])
const typing = new WeakMap<Draft, Input>()
// A reviewer can redirect a proposal to another draft without changing its original target.
const accepted = new WeakMap<Draft, string>()
export function markProposal(draft: Draft, proposalId: string) {
  accepted.set(draft, proposalId)
}
export function markTyping(d: Draft, field: string, start: number, end: number) {
  typing.set(d, { field, start, end })
}
function state(
  { title, tex, texProject, blocks, cursor, lastInsert, lastRewrite, frozenPapers, frozenRuns }: Draft,
  includePins: boolean,
): Page {
  // Store snapshots are immutable. Do not retain versions, attachments, other drafts or the project.
  return {
    title,
    tex,
    texProject,
    blocks,
    cursor,
    lastInsert,
    lastRewrite,
    ...(includePins && { frozenPapers, frozenRuns }),
  }
}
function pinsChanged(a: Page, b: Page) {
  return (
    (a.frozenPapers !== b.frozenPapers &&
      JSON.stringify(a.frozenPapers) !== JSON.stringify(b.frozenPapers)) ||
    (a.frozenRuns !== b.frozenRuns && JSON.stringify(a.frozenRuns) !== JSON.stringify(b.frozenRuns))
  )
}
function status(m: Message, draftId: string, acceptedId?: string): Flags {
  const proposal = m.proposal?.draftId === draftId || m.proposal?.id === acceptedId ? m.proposal : undefined
  const passage = m.passage?.draftId === draftId ? m.passage : undefined
  return {
    messageId: m.id,
    proposalId: proposal?.id,
    proposal: proposal?.status,
    blockId: passage?.blockId,
    applied: passage?.applied,
  }
}
function changes(previous: Project, p: Project, old: Draft, d: Draft) {
  // Typing does not need a second copy of every frozen reference or result.
  const includePins = pinsChanged(old, d)
  const input = typing.has(d)
  const before: Frame = { page: state(old, includePins), flags: [], runs: runChecks(previous, old, d, input) }
  const after: Frame = { page: state(d, includePins), flags: [], runs: runChecks(p, d, old, input) }
  if (previous.messages === p.messages) return { before, after }
  const messages = new Map(previous.messages.filter((m) => m.passage || m.proposal).map((m) => [m.id, m]))
  for (const m of p.messages) {
    const prev = messages.get(m.id)
    if (!prev) continue
    const was = status(prev, d.id, accepted.get(d)),
      now = status(m, d.id, accepted.get(d))
    if (was.proposal === now.proposal && was.applied === now.applied) continue
    before.flags.push(was)
    after.flags.push(now)
  }
  return { before, after }
}

function restore(p: Project, d: Draft, from: Frame, to: Frame) {
  Object.assign(d, structuredClone(to.page))
  cleanRestoredFallback(p, d, to.runs)
  // A cleared conversation stays cleared, and a later decision in chat wins.
  for (const [i, flag] of to.flags.entries()) {
    const m = p.messages.find((m) => m.id === flag.messageId)
    if (!m || JSON.stringify(status(m, d.id, flag.proposalId)) !== JSON.stringify(from.flags[i])) continue
    if (m.proposal && flag.proposal && m.proposal.id === flag.proposalId) m.proposal.status = flag.proposal
    if (m.passage && m.passage.blockId === flag.blockId) m.passage.applied = flag.applied
  }
}

const MAX_WEIGHT = 16 * 1024 ** 2
const MAX_STEPS = 80
export class DraftHistory {
  readonly reconcileRuns = reconcileRuns
  private stacks = new Map<string, Stack>()
  private replayed = new WeakSet<Draft>()
  private weight = 0
  private forget(id: string) {
    this.weight -= this.stacks.get(id)?.size ?? 0
    this.stacks.delete(id)
  }
  clear() {
    this.stacks.clear()
    this.weight = 0
  }
  prune(projects: Project[]) {
    const keep = new Set(projects.flatMap((p) => p.drafts.map((d) => key(p, d.id))))
    for (const id of this.stacks.keys()) if (!keep.has(id)) this.forget(id)
  }
  track(previous: Project, p: Project, old: Draft, d: Draft, at = Date.now()) {
    if (this.replayed.delete(d)) return
    const id = key(p, d.id)
    const stack: Stack = this.stacks.get(id) ?? { undo: [], redo: [], size: 0 }
    this.forget(id)
    const { before, after } = changes(previous, p, old, d)
    const input = typing.get(d)
    const prior = stack.undo.at(-1)
    const coalesce =
      input &&
      !('frozenPapers' in before.page) &&
      prior?.input &&
      !('frozenPapers' in prior.before.page) &&
      prior.input.field === input.field &&
      prior.input.end === input.start &&
      at >= prior.at &&
      at - prior.at <= 900 &&
      !stack.redo.length &&
      !before.flags.length &&
      !prior.before.flags.length
    const start = coalesce ? prior.before : before
    if (coalesce) stack.size -= stack.undo.pop()!.weight
    for (const dropped of stack.redo) stack.size -= dropped.weight
    stack.redo = []
    const weight = (JSON.stringify(start).length + JSON.stringify(after).length) * 2
    if (weight > MAX_WEIGHT) return
    stack.undo.push({ before: start, after, at, input, weight })
    stack.size += weight
    while (stack.undo.length > MAX_STEPS || stack.size > MAX_WEIGHT) stack.size -= stack.undo.shift()!.weight
    this.weight += stack.size
    this.stacks.set(id, stack)
    while (this.weight > MAX_WEIGHT || this.stacks.size > 12) this.forget(this.stacks.keys().next().value!)
  }
  label(p: Project) {
    const step = this.stacks.get(key(p, p.draftId))?.undo.at(-1)
    if (!step || !canRestoreRuns(p, step.before.runs)) return
    const a = step.before.page,
      b = step.after.page
    if ('frozenPapers' in a) return '撤销依据更新'
    if (b.lastInsert && a.lastInsert?.id !== b.lastInsert.id) return '撤销插入'
    if (b.lastRewrite && JSON.stringify(a.lastRewrite) !== JSON.stringify(b.lastRewrite)) return '撤销修改'
    return '撤销编辑'
  }
  can(p: Project, dir: Direction) {
    const step = this.stacks.get(key(p, p.draftId))?.[dir].at(-1)
    return !!step && canRestoreRuns(p, (dir === 'undo' ? step.before : step.after).runs)
  }
  travel(p: Project, dir: Direction) {
    const id = key(p, p.draftId)
    const d = currentDraft(p)
    const stack = this.stacks.get(id)
    const step = stack?.[dir].at(-1)
    if (!stack || !step) return
    const [from, to] = dir === 'undo' ? [step.after, step.before] : [step.before, step.after]
    if (!canRestoreRuns(p, to.runs)) return
    if (
      ('frozenPapers' in from.page && pinsChanged(d, from.page)) ||
      d.title !== from.page.title ||
      d.tex?.head !== from.page.tex?.head ||
      d.tex?.tail !== from.page.tex?.tail ||
      JSON.stringify(d.texProject) !== JSON.stringify(from.page.texProject) ||
      JSON.stringify(d.blocks) !== JSON.stringify(from.page.blocks)
    ) {
      this.forget(id)
      return
    }
    restore(p, d, from, to)
    this.replayed.add(d)
    stack[dir].pop()
    step.input = undefined
    stack[dir === 'undo' ? 'redo' : 'undo'].push(step)
    return { cursor: d.cursor, title: from.page.title !== to.page.title }
  }
}
