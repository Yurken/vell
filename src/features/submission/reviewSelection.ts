import type { Project, Submission } from '../../shared/model'
import { replyContext } from './replyOrigin'
import { archived } from './revisions'
import { conditionsFor } from './reviewConditions'
import type { Comment } from './shared'

// Local check only. Do not persist a second copy of the reply or share it with the model.
export function reviewTarget(p: Project, s: Submission, c: Comment) {
  const { state, result, live, original } = replyContext(p, s, c)
  return {
    projectId: p.id,
    submissionId: s.id,
    draftId: s.draftId,
    commentId: c.id,
    baseline: JSON.stringify([
      c,
      s.round,
      state,
      result && conditionsFor(result, c.text),
      live?.metricSummary,
      original?.metricSummary,
    ]),
  }
}
export type ReviewTarget = ReturnType<typeof reviewTarget>

export function currentReview(p: Project, target: ReviewTarget) {
  const review = p.review
  if (
    p.id !== target.projectId ||
    review?.submissionId !== target.submissionId ||
    review.commentId !== target.commentId ||
    archived(p, target.submissionId)
  )
    return
  const entry = p.submissions.find((s) => s.id === target.submissionId && s.draftId === target.draftId)
  const comment = entry?.comments.find((c) => c.id === target.commentId)
  if (!entry || !comment || reviewTarget(p, entry, comment).baseline !== target.baseline) return
  return { entry, comment, review }
}
