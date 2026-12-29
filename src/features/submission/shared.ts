export { submittedContent, submittedMarkdown } from './citations'
import { hasResult } from '../experiments/comparisonData'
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
  if (('\n\n' + reply.trim() + '\n\n').includes('\n\n' + text + '\n\n')) return reply
  const gap = !reply || reply.endsWith('\n\n') ? '' : reply.endsWith('\n') ? '\n' : '\n\n'
  return reply + gap + text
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
