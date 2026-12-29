import type { Message, Project, ReplyAddress, Submission } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { completeAnswer } from '../assistant/answerPlan'
import { archived } from './revisions'
import { replyAddress, replyContext } from './replyOrigin'
import { updateComment, type Comment } from './shared'

export function locateReply(p: Project, address: ReplyAddress) {
  const entry = p.submissions.find(
    (s) => s.id === address.submissionId && s.draftId === address.draftId && (s.round ?? 1) === address.round,
  )
  const index = entry?.comments.findIndex((c) => c.id === address.commentId) ?? -1
  if (!entry || index < 0) return
  return { entry, comment: entry.comments[index], number: index + 1, locked: archived(p, entry.id) }
}

export function eligibleReply(message: Message, entry: Submission, comment: Comment) {
  if (!completeAnswer(message)) return false
  const target = message.replyTarget
  // Earlier versions also supported manually choosing a general conversation answer.
  if (!target) return !message.submissionTarget
  return (
    !target.applied &&
    target.submissionId === entry.id &&
    target.commentId === comment.id &&
    target.draftId === entry.draftId &&
    target.round === (entry.round ?? 1)
  )
}

export function replyHit(p: Project, entry: Submission, comment: Comment): Hit {
  const active = p.review?.submissionId === entry.id ? p.review : undefined
  const query = active?.query?.trim()
  return {
    tab: 'submission',
    title: comment.text,
    category: '审稿意见',
    review: {
      submissionId: entry.id,
      commentId: comment.id,
      filter: active?.filter,
      query: query && comment.text.toLowerCase().includes(query.toLowerCase()) ? active?.query : undefined,
    },
  }
}

export function replyPreview(p: Project, entry: Submission, comment: Comment, message: Message) {
  const { state } = replyContext(p, entry, comment)
  return {
    projectId: p.id,
    address: replyAddress(entry, comment),
    state,
    id: message.id,
    sessionId: message.sessionId,
    answer: message.answer,
    baseline: message.replyTarget?.baseline,
  }
}

export function duplicateReply(reply: string, text: string) {
  const piece = text.trim()
  return !!piece && ('\n\n' + reply.trim() + '\n\n').includes('\n\n' + piece + '\n\n')
}

// Always re-read the target at commit, including its evidence, instead of appending
// to the comment selected in the UI when the model eventually finishes.
export function appendReply(
  p: Project,
  preview: ReturnType<typeof replyPreview>,
  text: string,
  stay = false,
) {
  if (p.id !== preview.projectId || !text.trim()) return false
  const target = locateReply(p, preview.address)
  if (!target || target.locked) return false
  const { entry, comment } = target
  const message = p.messages.find((m) => m.id === preview.id && m.sessionId === preview.sessionId)
  if (
    !message ||
    !eligibleReply(message, entry, comment) ||
    message.answer !== preview.answer ||
    message.replyTarget?.baseline !== preview.baseline ||
    replyContext(p, entry, comment).state !== preview.state ||
    duplicateReply(comment.reply, text)
  )
    return false
  const separator =
    !comment.reply || comment.reply.endsWith('\n\n') ? '' : comment.reply.endsWith('\n') ? '\n' : '\n\n'
  updateComment(comment, { reply: comment.reply + separator + text.trim() })
  if (message.replyTarget) message.replyTarget = { ...message.replyTarget, applied: true }
  if (stay) p.review = replyHit(p, entry, comment).review
  if (
    p.review?.submissionId === entry.id &&
    p.review.commentId === comment.id &&
    p.review.filter === 'resolved'
  )
    p.review.filter = 'all'
  return true
}
