import type { RefObject } from 'react'
import { paperTab, type Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { VenueRow, VenueScope, VenueView } from './directory'
import { venueKey } from './shared'

type Origin = 'tool' | 'submission'
export type Handoff = { origin: Origin; open: (hit: Hit) => void }
export type Destination = { venue: string; kind: 'paper' | 'submission'; id: string }
export type Navigation = {
  open: (target: Destination) => void
  focus?: Destination
  restored: RefObject<HTMLButtonElement | null>
}
export type DirectoryVisit = {
  initialQuery: string
  query: string
  view: VenueView
  scope: VenueScope
  picks: string[]
  compare: boolean
  target: Destination
}

// Session-only and bounded. Retain the directory controls, never the referenced
// document, its text, or the submission itself.
const trail = new Map<string, DirectoryVisit>()
const key = (projectId: string, origin: Origin) => JSON.stringify([projectId, origin])
export function rememberVenue(projectId: string, origin: Origin, visit: DirectoryVisit) {
  const id = key(projectId, origin)
  trail.delete(id)
  trail.set(id, visit)
  if (trail.size > 12) trail.delete(trail.keys().next().value!)
}
export function forgetVenue(projectId: string, origin: Origin) {
  trail.delete(key(projectId, origin))
}
export function priorVisit(projectId: string, origin: Origin, query: string) {
  const visit = trail.get(key(projectId, origin))
  const term = query.trim()
  if (!visit || (term && term !== visit.initialQuery && term !== visit.query)) return
  return visit
}

export function venueHit(project: Project, target: Destination, row: VenueRow | undefined): Hit | undefined {
  if (!row || row.key !== target.venue) return
  if (target.kind === 'paper') {
    if (!row.works.some((work) => work.papers.some((copy) => copy.id === target.id))) return
    const paper = project.papers.find((p) => p.id === target.id)
    if (!paper || paper.screening?.status === 'excluded') return
    return { tab: paperTab(paper.id), title: paper.title, category: '文献' }
  }
  if (!row.history.some((entry) => entry.id === target.id)) return
  const entry = project.submissions.find((s) => s.id === target.id)
  if (!entry || venueKey(entry.venue) !== target.venue) return
  return { tab: 'submission', title: entry.venue, category: '投稿', review: { submissionId: entry.id } }
}
