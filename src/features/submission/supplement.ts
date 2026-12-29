import { uid, type Project, type ReplyAddress, type Run } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { replyContext } from './replyOrigin'
import { locateReply } from './replyTarget'
import { resolveReferences } from './reviewState'
import { appendConditions, conditionsFor, type ConditionKey } from './reviewConditions'
import { appendResult, updateComment, type Comment } from './shared'

type Task = NonNullable<Project['supplement']>
type Target = NonNullable<ReturnType<typeof locateReply>>

function evidence(p: Project, { entry, comment: c, locked }: Target): Task['initial'] {
  const { block, run } = resolveReferences(p, entry, c)
  return {
    venue: entry.venue,
    text: c.text,
    reply: c.reply,
    blockId: c.blockId,
    paragraph: locked ? c.reviewed?.paragraph : block?.text,
    runId: c.runId,
    name: locked ? c.reviewed?.run?.name : run?.name,
    result: locked ? c.reviewed?.run?.result : run && hasResult(run) ? run.result : undefined,
  }
}

function restoreReview(p: Project, task: Task, comment: Comment) {
  const term = task.query?.trim().toLowerCase()
  p.review = {
    submissionId: task.submissionId,
    commentId: task.commentId,
    filter: comment.resolved ? 'all' : task.filter,
    query: term && comment.text.toLowerCase().includes(term) ? task.query : undefined,
  }
}

// Ordinary review navigation never starts a handoff. Only an explicit action may replace one.
export function beginSupplement(p: Project, address: ReplyAddress, replaceId?: string) {
  const target = locateReply(p, address)
  if (!target || target.locked || target.comment.resolved) return 'unavailable'
  const { supplement: previous, review } = p
  if (!previous || locateReply(p, previous)?.comment !== target.comment) {
    if (previous && previous.id !== replaceId) return 'switch'
    const active = review?.submissionId === address.submissionId ? review : undefined
    p.supplement = {
      ...address,
      id: uid(),
      filter: active?.filter === 'pending' ? 'pending' : 'all',
      query: active?.query,
      initial: evidence(p, target),
    }
  }
  p.review = {
    ...(review?.submissionId === address.submissionId ? review : {}),
    submissionId: address.submissionId,
    commentId: address.commentId,
  }
  p.scrolls.experiments = 0
  return 'ready'
}

export function supplementStatus(p: Project) {
  const task = p.supplement
  if (!task) return
  const target = locateReply(p, task)
  const current = target && evidence(p, target)
  const blocked = !target
    ? '原意见已移除'
    : target.locked
      ? '该轮已归档'
      : target.comment.resolved
        ? '该意见已处理'
        : ''
  const changed =
    current &&
    (Object.keys(current) as (keyof typeof current)[]).some((key) => current[key] !== task.initial[key])
  return { task, target, current, blocked, changed }
}

export function canSupplement(comment: Comment, run: Run) {
  return hasResult(run) && (comment.runId !== run.id || appendResult(comment.reply, run) !== comment.reply)
}

export function selectSupplement(p: Project, taskId: string, runId: string) {
  const status = supplementStatus(p)
  if (!status?.target || status.task.id !== taskId || status.blocked) return false
  const run = p.runs.find((r) => r.id === runId)
  if (runId && (!run || !canSupplement(status.target.comment, run))) return false
  status.task.candidateId = runId || undefined
  return true
}

export function previewSupplement(p: Project, selection: ConditionKey[] = []) {
  const status = supplementStatus(p)
  if (!status?.target || status.blocked || !status.current) return
  const { task, target, current, changed } = status
  const { entry, comment, number } = target
  const run = p.runs.find((r) => r.id === task.candidateId)
  if (!run || !canSupplement(comment, run)) return
  const rows = conditionsFor(run, comment.text).filter((row) => appendConditions('', run.name, [row]))
  const chosen = rows.filter((row) => selection.includes(row.key))
  if (chosen.length !== selection.length) return
  const selected = chosen.map((row) => row.key)
  const result = appendResult(comment.reply, run)
  const reply = chosen.length
    ? appendConditions(
        result,
        run.name,
        chosen,
        comment.runId !== run.id && current.name?.trim() === run.name.trim(),
      )
    : result
  const { state } = replyContext(p, entry, comment)
  return {
    // Recheck every visible option, not just the ones already selected. The
    // selection belongs to this preview only and never goes into the task.
    key: JSON.stringify([
      p.id,
      task,
      state,
      number,
      run.created,
      run.name,
      run.status,
      run.result,
      rows,
      selected,
    ]),
    rows,
    selected,
    current,
    number,
    round: task.round,
    changed,
    replacing: !!comment.runId && comment.runId !== run.id,
    runId: run.id,
    name: run.name,
    result: run.result.trim(),
    reply,
  }
}

export type SupplementPreview = NonNullable<ReturnType<typeof previewSupplement>>

export function confirmSupplement(
  p: Project,
  key: string,
  reviewedChanges = false,
  selected: ConditionKey[] = [],
) {
  const preview = previewSupplement(p, selected)
  const task = p.supplement
  if (!task || !preview || key !== preview.key || (preview.changed && !reviewedChanges)) return false
  const target = locateReply(p, task)
  if (!target) return false
  updateComment(target.comment, { runId: preview.runId, reply: preview.reply })
  restoreReview(p, task, target.comment)
  delete p.supplement
  return true
}

export function returnToReview(p: Project, taskId: string) {
  const task = p.supplement
  if (!task || task.id !== taskId) return false
  const target = locateReply(p, task)
  if (!target) return false
  restoreReview(p, task, target.comment)
  return true
}
