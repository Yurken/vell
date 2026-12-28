export { submittedContent, submittedMarkdown } from './citations'
import { hasResult } from '../experiments/comparisonData'
import { archived } from './revisions'
import { makeSnapshot } from '../writing/shared'
import { type Draft, type Project, type Run, type Submission } from '../../shared/model'

export type Comment = Submission['comments'][number]
export type ReviewState = NonNullable<Project['review']>
export const statuses: Submission['status'][] = ['准备中', '已投稿', '返修', '录用', '退稿']

export function reviewRows(submission: Submission, review: ReviewState) {
  const term = review.query?.trim().toLowerCase()
  return submission.comments
    .map((comment, i) => ({ comment, number: i + 1 }))
    .filter(({ comment: c }) => {
      if (review.filter === 'pending' && c.resolved) return false
      if (review.filter === 'resolved' && !c.resolved) return false
      return !term || c.text.toLowerCase().includes(term)
    })
}

export function appendResult(reply: string, run: Run) {
  if (!hasResult(run)) return reply
  const text = '「' + run.name + '」\n' + run.result.trim()
  if (reply.includes(text)) return reply
  return (reply.trim() ? reply.trimEnd() + '\n\n' : '') + text
}

export function saveSubmittedCopy(
  submission: Submission,
  draft: Draft,
  project: Pick<Project, 'papers' | 'runs' | 'removedPapers'>,
) {
  if (submission.snapshot || draft.id !== submission.draftId || !draft.blocks.some((b) => b.text.trim()))
    return false
  submission.snapshot = makeSnapshot(draft, project)
  if (submission.materials) submission.sentMaterials = structuredClone(submission.materials)
  return true
}

export function updateComment(comment: Comment, fields: Partial<Omit<Comment, 'id'>>) {
  const unverified =
    (fields.text !== undefined && fields.text !== comment.text) ||
    (fields.reply !== undefined && fields.reply !== comment.reply) ||
    ('runId' in fields && fields.runId !== comment.runId) ||
    ('blockId' in fields && fields.blockId !== comment.blockId)
  Object.assign(comment, fields)
  if (unverified || !comment.reply.trim()) comment.resolved = false
  if (comment.resolved || 'blockId' in fields || 'runId' in fields) {
    delete comment.recheck
    delete comment.reviewed
  }
}

export function activeReviewTarget(project: Project) {
  const { review } = project
  if (!review?.commentId || archived(project, review.submissionId)) return
  const submission = project.submissions.find((s) => s.id === review.submissionId)
  const row = submission && reviewRows(submission, review).find((r) => r.comment.id === review.commentId)
  if (!submission || !row || row.comment.resolved) return
  return { venue: submission.venue, ...row }
}

export function attachResult(project: Project, commentId: string, runId: string) {
  const target = activeReviewTarget(project)
  const run = project.runs.find((r) => r.id === runId)
  if (!target || target.comment.id !== commentId || !run || !hasResult(run)) return false
  if (target.comment.runId && target.comment.runId !== runId) return false
  updateComment(target.comment, { runId, reply: appendResult(target.comment.reply, run) })
  return true
}
