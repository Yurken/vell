import { useState } from 'react'
import type { EditProject, Go, Project } from '../../shared/model'
import { focusReplyField } from '../submission/useReplyPreview'
import {
  confirmSupplement,
  previewSupplement,
  returnToReview,
  selectSupplement,
  supplementStatus,
  type SupplementPreview,
} from '../submission/supplement'

export function useSupplement(project: Project, edit: EditProject, go: Go) {
  const status = supplementStatus(project)
  const task = status?.task
  const [preview, show] = useState<SupplementPreview>()
  const [error, fail] = useState(false)

  function choose(id: string) {
    if (!task) return
    edit((p) => {
      selectSupplement(p, task.id, id)
    })
  }

  function open(id: string) {
    if (!task) return
    let next: SupplementPreview | undefined
    edit((p) => {
      if (selectSupplement(p, task.id, id)) next = previewSupplement(p)
    })
    show(next)
    fail(!next)
  }

  function back(approved?: boolean) {
    if (!task) return
    let done = false
    edit((p) => {
      done =
        preview && approved !== undefined
          ? confirmSupplement(p, preview.key, approved)
          : returnToReview(p, task.id)
    })
    if (!done) return fail(true)
    show(undefined)
    go('submission')
    requestAnimationFrame(() => focusReplyField(task))
  }

  function end() {
    edit((p) => {
      if (p.supplement?.id === task?.id) delete p.supplement
    })
  }
  return {
    status,
    choose,
    open,
    back,
    end,
    preview,
    error: error || (!!preview && previewSupplement(project)?.key !== preview.key),
    close: () => {
      show(undefined)
      fail(false)
    },
  }
}
