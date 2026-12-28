import { useRef, useState, useCallback } from 'react'
import { currentLocation, navigate, type Hit, type Location } from './shared'
import type { Project, EditProject, Tab, Go } from '../../shared/model'
import { paperTab, type Source } from '../../shared/model'

export function useNavigation(project: Project, edit: EditProject, after: () => void) {
  const past = useRef<Location[]>([])
  const future = useRef<Location[]>([])
  const [noteId, setNoteId] = useState<string>()
  const go: Go = useCallback(
    (tab, focus) => {
      const p = project
      if (p.view !== tab || focus) {
        past.current.push(currentLocation(p))
        if (past.current.length > 100) past.current.shift()
        future.current = []
        edit((d) => navigate(d, { tab, focus, returnTo: focus && tab !== p.view ? p.view : undefined }))
      }
      after()
    },
    [project, edit, after],
  )
  const visit = (stack: Location[], other: Location[]) => {
    const dest = stack.pop()
    if (!dest) return
    other.push(currentLocation(project))
    edit((p) => navigate(p, dest))
    after()
  }
  const goBack = () => visit(past.current, future.current)
  const goForward = () => visit(future.current, past.current)
  const close = (tab: Tab) => {
    if (project.view === tab) {
      const next = project.tabs.at(Math.max(project.tabs.indexOf(tab) - 1, 0))
      go(next === tab ? (project.tabs[1] ?? 'home') : (next ?? 'home'))
    }
    edit((p) => {
      if (p.view !== tab) p.tabs = p.tabs.filter((t) => t !== tab)
    })
  }
  const [preview, setPreview] = useState<{ id: string; fromSearch: boolean }>()
  const openRun = (id: string) => setPreview({ id, fromSearch: false })
  const [writeKey, refreshEditor] = useState(0)
  function pick(hit: Hit) {
    if (hit.runId) {
      after()
      setPreview({ id: hit.runId, fromSearch: true })
      return
    }
    if (hit.review || hit.draftId)
      edit((p) => {
        if (hit.review) p.review = hit.review
        if (hit.draftId) p.draftId = hit.draftId
        if (hit.passage) {
          const draft = p.drafts.find((d) => d.id === hit.draftId)
          if (draft) draft.cursor = { blockId: hit.passage.blockId, offset: hit.passage.offset }
        }
      })
    if (hit.noteId) setNoteId(hit.noteId)
    go(hit.tab, hit.source)
    if (hit.passage) {
      const { blockId, offset, length } = hit.passage
      refreshEditor((x) => x + 1)
      requestAnimationFrame(() => {
        const area = document.getElementById(blockId)?.querySelector('textarea')
        area?.focus({ preventScroll: true })
        area?.setSelectionRange(offset, offset + length)
        area?.scrollIntoView({ block: 'center' })
      })
    }
  }
  const openSource = (source: Source) => go(paperTab(source.paperId), source)
  const returnTo = project.returnTo
  const returnFromSource = returnTo
    ? () => {
        if (past.current.at(-1)?.tab === returnTo) goBack()
        else go(returnTo)
      }
    : undefined
  return {
    go,
    goBack,
    goForward,
    close,
    openSource,
    returnFromSource,
    noteId,
    pick,
    openRun,
    writeKey,
    closeRun: () => setPreview(undefined),
    fromSearch: preview?.fromSearch,
    run: project.runs.find((r) => r.id === preview?.id),
    setNoteId,
    back: !!past.current.length,
    forward: !!future.current.length,
  }
}
