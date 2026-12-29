import { useState } from 'react'
import { currentDraft, type Project } from '../../shared/model'
import { workspaceStore as store } from '../workspace/useWorkspace'
import { forgetSearch } from './continuation'

function selection(project: Project) {
  if (project.view !== 'write') return
  const { id, cursor, modified = 0 } = currentDraft(project)
  if (!cursor || (cursor.end !== undefined && cursor.selectionAt !== modified)) return
  return { id, cursor, modified }
}

// Chromium may collapse a restored selection when the native dialog gives
// focus back to the editor. Only restore on explicit dismissal after a return.
export function useSearchDismiss(project: Project, returned: boolean, close: () => void) {
  const [saved] = useState(() => (returned ? selection(project) : undefined))
  const projectId = project.id
  return () => {
    forgetSearch(projectId)
    close()
    if (!saved) return
    requestAnimationFrame(() => {
      const data = store.get().data
      if (data?.active !== projectId || document.querySelector('dialog[open]')) return
      const current = data.projects.find((p) => p.id === projectId)
      if (!current || current.view !== 'write' || current.draftId !== saved.id) return
      const draft = currentDraft(current)
      const { blockId, offset, end, backward } = saved.cursor
      if ((draft.modified ?? 0) !== saved.modified || !draft.blocks.some((b) => b.id === blockId)) return
      const area = document.getElementById(blockId)?.querySelector('textarea')
      if (!area?.closest('.manuscript')) return
      area.focus({ preventScroll: true })
      area.setSelectionRange(offset, end ?? offset, backward ? 'backward' : 'forward')
    })
  }
}
