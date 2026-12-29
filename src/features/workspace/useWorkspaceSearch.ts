import { useLayoutEffect, useState, useCallback } from 'react'
import type { Workspace } from '../../shared/model'
import type { Hit } from './shared'
import type { WorkspaceQuery, WorkspaceResult } from '../search/workspaceSearch'
import { workspaceStore as store } from './useWorkspace'
import { takeSearch, transferSearch, type SearchTrail } from './searchJourney'

export type SearchReturn = { label: string; blocked: boolean; go: () => void; runId?: string }

export function useWorkspaceSearch(
  workspace: Workspace,
  blocked: boolean,
  pick: (hit: Hit) => void,
  open: () => void,
  closeRun: () => void,
  notify: (text: string) => void,
) {
  const { active, projects } = workspace
  const [resume, setResume] = useState<WorkspaceQuery>()
  const [trail, setTrail] = useState<SearchTrail>()
  const consumed = useCallback(() => setResume(undefined), [])
  useLayoutEffect(() => {
    const next = takeSearch(active)
    if (!next) return
    if (next.hit) {
      setTrail(next.trail)
      pick(next.hit)
    } else {
      setResume(next.trail.position)
      open()
    }
  }, [active, pick, open])
  function switchTo(id: string, route: SearchTrail, hit?: Hit) {
    if (!transferSearch(id, route, () => store.activateProject(active, id), hit))
      notify('项目已变更，请重新搜索。')
  }
  function visit(result: WorkspaceResult, position: WorkspaceQuery) {
    if (store.get().data?.projects !== projects) return
    const next = { origin: active, position, runId: result.hit.runId }
    if (result.projectId === active) {
      setTrail(next)
      pick(result.hit)
    } else if (!blocked) switchTo(result.projectId, next, result.hit)
  }
  const same = trail?.origin === active
  const back: SearchReturn | undefined =
    trail && projects.some((p) => p.id === trail.origin)
      ? {
          label: same ? '返回搜索' : '返回原项目',
          blocked: !same && blocked,
          runId: same ? undefined : trail.runId,
          go: () => {
            if (same) {
              closeRun()
              setTrail(undefined)
              setResume(trail.position)
              open()
            } else if (!blocked) switchTo(trail.origin, trail)
          },
        }
      : undefined
  return { projects, blocked, visit, back, resume, consumed }
}
