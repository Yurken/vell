import { useState } from 'react'
import type { EditProject, Go, Project } from '../../shared/model'
import { focusReplyField } from '../submission/useReplyPreview'
import type { ConditionKey } from '../submission/reviewConditions'
import {
  confirmSupplement,
  previewSupplement,
  returnToReview,
  selectSupplement,
  setSupplementTrack,
  supplementStatus,
  type SupplementPreview,
} from '../submission/supplement'

type TrackingChange = {
  taskId: string
  planRunId: string
  previousPlanRunId?: string
  previousCandidateId?: string
  label: string
}

export function useSupplement(project: Project, edit: EditProject, go: Go) {
  const status = supplementStatus(project)
  const task = status?.task
  const [preview, show] = useState<SupplementPreview>()
  const [failed, fail] = useState(false)
  const [pending, confirm] = useState<TrackingChange>()
  const error = failed || (!!preview && previewSupplement(project, preview.selected)?.key !== preview.key)

  function choose(id: string) {
    if (!task) return
    let done = false
    edit((p) => {
      done = selectSupplement(p, task.id, id)
    })
    fail(!done)
  }

  function track(change: TrackingChange) {
    let done = false
    const { taskId, planRunId, previousPlanRunId, previousCandidateId } = change
    edit((p) => {
      done = setSupplementTrack(p, taskId, planRunId, previousPlanRunId, previousCandidateId)
    })
    confirm(undefined)
    fail(!done)
  }

  function requestTrack(planRunId: string, label: string) {
    if (!task || planRunId === task.planRunId) return
    const change = {
      taskId: task.id,
      planRunId,
      previousPlanRunId: task.planRunId,
      previousCandidateId: task.candidateId,
      label,
    }
    if (task.planRunId || task.candidateId) confirm(change)
    else track(change)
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

  function change(selected: ConditionKey[]) {
    if (!preview || error) return
    const next = previewSupplement(project, selected)
    if (next) show(next)
    else fail(true)
  }

  function back(approved?: boolean) {
    if (!task) return
    let done = false
    edit((p) => {
      done =
        preview && approved !== undefined
          ? confirmSupplement(p, preview.key, approved, preview.selected)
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
    requestTrack,
    pending: pending?.taskId === task?.id ? pending : undefined,
    cancelTrack: () => confirm(undefined),
    confirmTrack: () => pending && track(pending),
    open,
    change,
    back,
    end,
    preview,
    error,
    close: () => {
      show(undefined)
      fail(false)
    },
  }
}
