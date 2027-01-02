import { guardDraftNavigation } from '../../shared/useDialogDraft'
import { useLayoutEffect } from 'react'
import { createProject, type Place, type Project } from '../../shared/model'
import { workspaceStore as store } from './useWorkspace'
import { projectPosition } from './recentWork'

// The project switch remounts the work area. Keep only a one-shot destination,
// then resolve against the mounted project's current history.
let continueIn: string | undefined

export function useProjectSwitch(
  project: Project,
  blocked: boolean,
  resume: (place: Place) => void,
  close: () => void,
  notify: (text: string) => void,
) {
  useLayoutEffect(() => {
    const target = continueIn
    continueIn = undefined
    if (target !== project.id || project.view !== 'home') return
    const position = projectPosition(project)
    if (position) resume(position.place)
  }, [project, resume])

  function activate(id: string, restore = false) {
    if (blocked || guardDraftNavigation()) return
    const data = store.get().data
    const target = data?.projects.find((p) => p.id === id)
    if (!target || data?.active !== project.id) return notify('项目已变更，请重新选择。')
    if (id === project.id) {
      const last = restore && target.view === 'home' ? projectPosition(target) : undefined
      if (last) resume(last.place)
      close()
      return
    }
    continueIn = restore && target.view === 'home' ? id : undefined
    if (!store.activateProject(project.id, id)) {
      continueIn = undefined
      return notify('项目已变更，请重新选择。')
    }
    close()
  }
  function create(name: string) {
    if (blocked || guardDraftNavigation() || !name.trim() || store.get().data?.active !== project.id) return
    store.edit((w) => {
      const next = createProject(name.trim())
      w.projects.unshift(next)
      w.active = next.id
    })
    close()
  }
  return { activate, create, blocked }
}
