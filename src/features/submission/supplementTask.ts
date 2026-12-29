import { uid, type Project, type ReplyAddress } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { locateReply } from './replyTarget'
import { resolveReferences } from './reviewState'
import type { Comment } from './shared'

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

export function restoreReview(p: Project, task: Task, comment: Comment) {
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

export function returnToReview(p: Project, taskId: string) {
  const task = p.supplement
  if (!task || task.id !== taskId) return false
  const target = locateReply(p, task)
  if (!target) return false
  restoreReview(p, task, target.comment)
  return true
}
