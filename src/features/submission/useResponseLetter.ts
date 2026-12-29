import { useState } from 'react'
import type { EditProject, Submission } from '../../shared/model'
import type { ReviewState } from './shared'
import { responsePreview } from './reviewState'
import { focusReplyField } from './useReplyPreview'
import type { LetterOptions } from './useResponseExport'

type Back = { review: ReviewState; target: string; options: LetterOptions }

export function useResponseLetter(entry: Submission, review: ReviewState, edit: EditProject) {
  const [open, show] = useState(false)
  const [back, remember] = useState<Back>()
  function inspect(id: string, options: LetterOptions, key: string) {
    let found = false
    edit((p) => {
      const target = p.submissions.find((s) => s.id === entry.id)
      if (!target) return
      const preview = responsePreview(target, options.paragraphs, p)
      if (preview.key !== key || !preview.pending.some((item) => item.id === id)) return
      // Keep the opinion visible when it is marked complete, even under a pending-only filter.
      p.review = { submissionId: target.id, commentId: id }
      found = true
    })
    if (!found) return
    remember({ review, target: id, options })
    show(false)
    requestAnimationFrame(() => focusReplyField({ submissionId: entry.id, commentId: id }))
  }
  function start() {
    if (back && review.commentId === back.target && !review.filter && !review.query)
      edit((p) => {
        p.review = { ...back.review }
      })
    show(true)
  }
  function close() {
    remember(undefined)
    show(false)
  }
  return { open, back, start, close, inspect }
}
