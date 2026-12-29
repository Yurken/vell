import type { Project, Tab } from '../../shared/model'
import type { SurveyRow } from './surveyUsage'

export type SurveyForm = {
  draftId: string
  section: string
  heading: string
  title: string
  expanded?: Set<string>
  excluded: Set<string>
  approved: Map<string, string>
  filter: '全部' | SurveyRow['status']
  query: string
  anchor?: string
}
type Saved = { projectId: string; destination: Tab; form: SurveyForm; scroll: number }
let suspended: Saved | undefined

// Unconfirmed choices are only for Back from an explicit source/paragraph visit.
// They never enter project data, backups, or another project's preview.
export function suspendSurvey(position: Saved) {
  suspended = position
}
export function returnSurvey(p: Project) {
  if (!suspended || suspended.projectId !== p.id || p.view !== 'matrix') return
  const next = p.history?.forward.at(-1)
  if (next?.tab !== suspended.destination) return
  if (next.tab === 'write' && next.draftId !== suspended.form.draftId) return
  return suspended
}
export function clearSurvey(projectId: string) {
  if (suspended?.projectId === projectId) suspended = undefined
}
