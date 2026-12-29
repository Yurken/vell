import { useEffect, useState } from 'react'
import type { Project, Source } from '../../shared/model'
import { validNoteLink } from './sourceNotes'
import { currentCell, changes, saveCell, sameAnchor } from './reviewHistory'
import { columns, type EditCell, type LibraryProps, type Column } from './shared'
import type { CellVersion } from './types'

type CellRequest = { paperId: string; field: Column; focus?: Source; base: CellVersion }
export type CellState = {
  form: CellVersion
  history?: boolean
  restored?: number
  scope?: string
  query?: string
}
export type CellSession = CellRequest & { state: CellState }

// Only keep an in-progress form when the user explicitly goes to the PDF.
// A module-local handoff avoids storing unconfirmed revisions in the project.
let suspended: { projectId: string; session: CellSession } | undefined

function resume(project: Project) {
  if (suspended?.projectId !== project.id) return
  const { session } = suspended
  if (project.papers.some((p) => p.id === session.paperId)) return session
}

function sessionFor({ paper, field }: EditCell, history = false, focus?: Source): CellSession {
  const base = currentCell(paper, field)
  return {
    paperId: paper.id,
    field,
    focus,
    base,
    state: {
      form: base,
      history:
        history || !!(focus && !sameAnchor(focus, base.source) && paper.checks?.[field]?.history?.length),
    },
  }
}

export function useComparison({ project, edit, notify, openSource, focusCell, onCellClosed }: LibraryProps) {
  const [session, setSession] = useState<CellSession | undefined>(() => resume(project))
  const paper = project.papers.find((p) => p.id === session?.paperId)
  useEffect(() => {
    if (!focusCell) return
    const target = project.papers.find((p) => p.id === focusCell.paperId)
    if (target && columns[focusCell.field]) {
      setSession(sessionFor({ paper: target, field: focusCell.field }, false, focusCell.source))
    } else notify('未找到对应文献或对比项。')
    onCellClosed?.()
  }, [focusCell, onCellClosed, notify, project.papers])
  function close() {
    if (suspended?.projectId === project.id) suspended = undefined
    setSession(undefined)
  }
  function open(source: Source, state: CellState) {
    if (!session) return
    suspended = { projectId: project.id, session: { ...session, state } }
    openSource(source)
  }
  function save(version: CellVersion, origin: CellVersion) {
    if (!session) return false
    const { paperId, field, base } = session
    let accepted = false,
      changed = false
    edit((p) => {
      if (p.id !== project.id || !validNoteLink(p.notes, version, base, origin)) return
      const target = p.papers.find((item) => item.id === paperId)
      if (!target || target.screening?.status === 'excluded') return
      const live = currentCell(target, field)
      if (live.modified !== base.modified || changes(base, live).length) return
      if (version.source && version.source.paperId !== target.id) return
      accepted = true
      changed = saveCell(target, field, version)
    })
    if (accepted) {
      close()
      if (changed) notify('已更新' + columns[field])
    }
    return accepted
  }
  return {
    session,
    paper,
    start: (cell: EditCell, history = false) => setSession(sessionFor(cell, history)),
    close,
    open,
    save,
  }
}
