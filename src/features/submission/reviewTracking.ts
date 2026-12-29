import type { Project } from '../../shared/model'
import type { RecordItem } from './reviewEvidence'
import { currentReview, type ReviewTarget } from './reviewSelection'
import { replyAddress } from './replyOrigin'
import { locateReply } from './replyTarget'
import { beginSupplement } from './supplementTask'
import { trackRuns } from './supplementTrack'

// The approval applies only to the exact opinion, previous task and planned run shown.
export function trackingOffer(p: Project, target: ReviewTarget, row: RecordItem) {
  const active = currentReview(p, target)
  if (!active || active.comment.resolved || row.kind !== '实验' || !row.track) return
  const { entry, comment } = active
  const root = trackRuns(p, row.id).find((r) => r.id === row.id)
  if (!root || root.status !== row.track || root.name !== row.title) return
  const task = p.supplement
  const existing = task && locateReply(p, task)
  const switching = !!task && existing?.comment !== comment
  const replacing =
    !!task && !switching && task.planRunId !== root.id && (task.planRunId !== undefined || !!task.candidateId)
  return {
    row,
    target,
    number: entry.comments.indexOf(comment) + 1,
    switching,
    replacing,
    priorText: existing?.comment.text ?? task?.initial.text,
    priorRun: task?.planRunId && p.runs.find((r) => r.id === task.planRunId)?.name,
    priorResult: task?.candidateId && p.runs.find((r) => r.id === task.candidateId)?.name,
    // Used locally only. Never record planned values in a reply, model material or task.
    baseline: JSON.stringify([root, task, existing?.comment, existing?.locked]),
  }
}
export type TrackingOffer = NonNullable<ReturnType<typeof trackingOffer>>

export function acceptTracking(p: Project, offer: TrackingOffer, approved = false) {
  const { target, row } = offer
  const live = trackingOffer(p, target, row)
  if (!live || JSON.stringify(live) !== JSON.stringify(offer)) return false
  if ((live.switching || live.replacing) && !approved) return false
  const active = currentReview(p, target)
  if (!active) return false
  const address = replyAddress(active.entry, active.comment)
  if (beginSupplement(p, address, p.supplement?.id) !== 'ready' || !p.supplement) return false
  if (p.supplement.planRunId !== row.id) {
    p.supplement.planRunId = row.id
    delete p.supplement.candidateId
  }
  return true
}
