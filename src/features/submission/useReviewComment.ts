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
  const [dialog, setDialog] = useState<'new' | 'edit' | 'evidence' | 'reply' | 'switch'>()
  const [switchFrom, setSwitchFrom] = useState<{
    task: NonNullable<Project['supplement']>
    destination: string
  }>()
  const review: ReviewState =
    project.review?.submissionId === sub.id ? project.review : { submissionId: sub.id }
  const rows = reviewRows(sub, review)
  const current = rows.find((r) => r.comment.id === review.commentId) ?? rows[0]
  const comment = current?.comment
  const pending = sub.comments.filter((c) => !c.resolved).length
  const close = () => {
    setDialog(undefined)
    setSwitchFrom(undefined)
  }
  const destination = comment && JSON.stringify([project.id, replyAddress(sub, comment), comment])
  const switchStale =
    dialog === 'switch' &&
    (!switchFrom ||
      switchFrom.destination !== destination ||
      JSON.stringify(switchFrom.task) !== JSON.stringify(project.supplement))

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
    if (switchStale) return
    const replaceId = dialog === 'switch' ? switchFrom?.task.id : undefined
    let outcome: string = ''
    edit((p) => {
      if (replaceId && JSON.stringify(p.supplement) !== JSON.stringify(switchFrom?.task)) return
      outcome = beginSupplement(p, address, replaceId)
    })
    if (outcome === 'switch' && project.supplement) {
      setSwitchFrom({ task: project.supplement, destination })
      setDialog('switch')
    }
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
    switchTask: switchFrom?.task,
    switchStale,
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
