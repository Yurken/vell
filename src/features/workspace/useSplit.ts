import {
  paperTab,
  type Project,
  type EditProject,
  type Source,
  type Place,
  type Viewport,
} from '../../shared/model'
import { defaultPosition, previousPosition, rememberSplit, splitSelection } from './splitState'

export function useSplit(project: Project, edit: EditProject, move: (where: Place, force: boolean) => void) {
  function display(split?: Viewport) {
    if (split) move({ tab: 'write', split: structuredClone(split) }, true)
  }
  function suspendSplit() {
    edit((p) => {
      rememberSplit(p)
      delete p.split
    })
  }
  function openFull() {
    const view = project.split
    if (!view) return
    move(
      { tab: paperTab(view.paperId), peek: structuredClone(view), focus: view.focus, returnTo: 'write' },
      true,
    )
  }
  return {
    openFull,
    suspendSplit,
    toggleSplit: () => (project.split ? suspendSplit() : display(defaultPosition(project))),
    showInSplit: (source: Source) => display(splitSelection(project, source)),
    chooseSplit: (id: string) => {
      const paper = project.papers.find((f) => f.id === id)
      if (paper && project.split?.paperId !== id) display(previousPosition(project, paper))
    },
  }
}
