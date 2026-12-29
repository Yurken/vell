import { useState } from 'react'
import type { EditProject, Project } from '../../shared/model'
import type { RecordItem } from './reviewEvidence'
import type { ReviewTarget } from './reviewSelection'
import { acceptTracking, trackingOffer, type TrackingOffer } from './reviewTracking'

export function useReviewTracking(
  project: Project,
  target: ReviewTarget,
  edit: EditProject,
  done: () => void,
) {
  const [original] = useState(project)
  const [offer, show] = useState<TrackingOffer>()
  const [stale, fail] = useState(false)
  function save(choice: TrackingOffer, approved: boolean) {
    let saved = false
    edit((p) => {
      saved = acceptTracking(p, choice, approved)
    })
    show(undefined)
    if (saved) done()
    else fail(true)
  }
  function start(row: RecordItem) {
    const choice = trackingOffer(original, target, row)
    if (!choice) return fail(true)
    if (choice.switching || choice.replacing) show(choice)
    else save(choice, false)
  }
  return { offer, start, stale, close: () => show(undefined), confirm: () => offer && save(offer, true) }
}
