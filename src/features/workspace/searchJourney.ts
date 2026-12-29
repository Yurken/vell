import type { Hit } from './shared'
import type { WorkspaceQuery } from '../search/workspaceSearch'

export type SearchTrail = { origin: string; position: WorkspaceQuery; runId?: string }
type Handoff = { destination: string; trail: SearchTrail; hit?: Hit }

// WorkArea remounts on a project switch. Retain one in-flight navigation,
// never the projects, result list, selected material, or model history.
let pending: Handoff | undefined
export function transferSearch(destination: string, trail: SearchTrail, activate: () => boolean, hit?: Hit) {
  pending = { destination, trail, hit }
  if (activate()) return true
  pending = undefined
  return false
}
export function takeSearch(destination: string) {
  const next = pending
  pending = undefined
  if (next?.destination === destination) return next
}
