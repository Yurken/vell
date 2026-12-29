import { useState } from 'react'
import { uid, type EditProject, type Project, type Submission } from '../../shared/model'
import { canResolve } from './reviewState'
import { archived } from './revisions'
import { replyAddress } from './replyOrigin'
import { beginSupplement } from './supplement'
import { reviewRows, updateComment, type Comment, type ReviewState } from './shared'

export function useReviewComment(
  project: Project,
  sub: Submission,
  edit: EditProject,
  experiments: () => void,
) {
  const [dialog, setDialog] = useState<'new' | 'edit' | 'evidence' | 'reply' | 'letter' | 'switch'>()
  const review: ReviewState =
    project.review?.submissionId === sub.id ? project.review : { submissionId: sub.id }
  const rows = reviewRows(sub, review)
  const current = rows.find((r) => r.comment.id === review.commentId) ?? rows[0]
  const comment = current?.comment
  const pending = sub.comments.filter((c) => !c.resolved).length
  const close = () => setDialog(undefined)

  function choose(fields: Partial<ReviewState>) {
    edit((p) => {
      p.review = { ...review, ...fields }
    })
  }
  function change(fields: Partial<Omit<Comment, 'id'>>) {
    edit((p) => {
      const entry = p.submissions.find((s) => s.id === sub.id)
      const c = entry?.comments.find((r) => r.id === comment.id)
      if (!entry || !c || archived(p, sub.id)) return
      if (fields.resolved && !canResolve(p, entry, c)) return
      updateComment(c, fields)
      p.review = { ...review, commentId: c.id }
      if (review.filter === 'resolved' && !c.resolved) p.review.filter = 'all'
      if (fields.text !== undefined) p.review.query = ''
    })
  }
  function supplement() {
    const address = replyAddress(sub, comment)
    const replaceId = dialog === 'switch' ? project.supplement?.id : undefined
    let outcome: string = ''
    edit((p) => {
      outcome = beginSupplement(p, address, replaceId)
    })
    if (outcome === 'switch') setDialog('switch')
    if (outcome === 'ready') {
      close()
      experiments()
    }
  }
  function saveComment(text: string) {
    if (dialog === 'new') {
      const id = uid()
      edit((p) => {
        if (archived(p, sub.id)) return
        p.submissions.find((s) => s.id === sub.id)?.comments.push({ id, text, reply: '', resolved: false })
        p.review = { submissionId: sub.id, commentId: id }
      })
    } else change({ text })
    close()
  }
  return {
    dialog,
    setDialog,
    close,
    review,
    rows,
    current,
    comment,
    pending,
    choose,
    change,
    saveComment,
    supplement,
  }
}
