import { useState } from 'react'
import { paperTab, type EditProject, type Project, type Source, type Place } from '../../shared/model'
import { restorePaper } from '../library/removal'
import { currentLocation } from './shared'
import { splitSelection } from './splitState'
import { changeLocation } from './edits'

type Target = { source: Source; fromRunId?: string }

export function sourceLocation(p: Project, source: Source): Place {
  if (p.view === 'write' && p.split) {
    const split = splitSelection(p, source)
    if (split) return { tab: 'write', split }
  }
  const tab = paperTab(source.paperId)
  return { tab, focus: source, returnTo: tab === p.view ? undefined : p.view }
}

export function restoreAndLocate(p: Project, { source, fromRunId }: Target) {
  const from = currentLocation(p)
  if (!restorePaper(p, source.paperId)) return false
  if (fromRunId) from.runId = fromRunId
  changeLocation(sourceLocation(p, source), from)(p)
  return true
}

export function useSourceNavigation(
  project: Project,
  edit: EditProject,
  move: (to: Place, force: boolean, fromRunId?: string) => void,
  openRun: (id: string) => void,
  after: () => void,
) {
  const [pending, restore] = useState<Target>()
  function openSource(source: Source, fromRunId?: string) {
    if (project.removedPapers?.some((item) => item.paper.id === source.paperId)) {
      restore({ source, fromRunId })
      return
    }
    move(sourceLocation(project, source), true, fromRunId)
  }
  function cancelRestore() {
    if (pending?.fromRunId) openRun(pending.fromRunId)
    restore(undefined)
  }
  function confirmRestore() {
    if (!pending) return
    let ok = false
    edit((p) => {
      ok = restoreAndLocate(p, pending)
    })
    if (!ok) return cancelRestore()
    restore(undefined)
    after()
  }
  return { openSource, removedSource: pending?.source, confirmRestore, cancelRestore }
}
