import { restorePaper } from '../library/removal'
import { useEffect, useState, useCallback } from 'react'
import { currentLocation, remember, navigate, travel, type Hit, type Location } from './shared'
import type { Project, EditProject, Tab, Go, Viewport } from '../../shared/model'
import { paperAt, paperTab, type Source } from '../../shared/model'

function viewFor(p: Project, source?: Source): Viewport | undefined {
  const paper = source
    ? p.papers.find((f) => f.id === source.paperId)
    : (paperAt(p) ??
      p.papers.find((f) => paperTab(f.id) === p.tabs.filter((t) => t.startsWith('pdf:')).at(-1)) ??
      p.papers[0])
  if (!paper) return
  return {
    paperId: paper.id,
    page: source?.page ?? paper.page,
    scroll: source ? 0 : paper.scroll,
    zoom: paper.zoom,
    spread: paper.spread,
    focus: source ?? p.focus,
  }
}

export function useNavigation(project: Project, edit: EditProject, after: () => void) {
  const [preview, setPreview] = useState<{ id: string; fromSearch: boolean }>()
  const [focusCell, focus] = useState<NonNullable<Hit['matrixCell']> & { source?: Source }>()
  const [submissionStart, openSubmission] = useState<Pick<Hit, 'venue' | 'submissionField'>>()
  const [removedSource, restore] = useState<Source>()
  const [submitted, setSubmitted] = useState<{ id: string; blockId?: string }>()
  const [writeKey, refreshEditor] = useState(0)
  const setNoteId = (id?: string) =>
    edit((p) => {
      p.noteId = id
    })
  const move = useCallback(
    (to: Location, force = false, fromRunId?: string) => {
      if (force || project.view !== to.tab || to.focus) {
        const from = currentLocation(project)
        if (fromRunId) from.runId = fromRunId
        edit((p) => {
          if (navigate(p, to)) remember(p, from)
        })
      }
      after()
    },
    [project, edit, after],
  )
  const go: Go = useCallback(
    (tab, focus) => move({ tab, focus, returnTo: focus && tab !== project.view ? project.view : undefined }),
    [move, project.view],
  )
  const visit = (direction: 'back' | 'forward') => {
    let runId: string | undefined
    edit((p) => {
      runId = travel(p, direction)?.runId
    })
    if (runId) setPreview({ id: runId, fromSearch: true })
    after()
  }
  const close = (tab: Tab) => {
    if (project.pinned?.includes(tab)) return
    if (project.view === tab) {
      const index = project.tabs.indexOf(tab)
      go(project.tabs[index - 1] ?? project.tabs[index + 1] ?? 'home')
    }
    edit((p) => {
      if (p.view !== tab) {
        p.tabs = p.tabs.filter((t) => t !== tab)
        p.recent = [tab, ...(p.recent ?? []).filter((t) => t !== tab)].slice(0, 10)
      }
    })
  }
  const reopen = useCallback(() => {
    const tab = project.recent?.find((t) => !project.tabs.includes(t))
    if (tab) go(tab)
  }, [go, project.recent, project.tabs])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        reopen()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [reopen])
  function pin(tab: Tab) {
    edit((p) => {
      const pinned = (p.pinned ??= [])
      if (pinned.includes(tab)) p.pinned = pinned.filter((t) => t !== tab)
      else pinned.push(tab)
      p.tabs.sort((a, b) => Number(p.pinned?.includes(b)) - Number(p.pinned?.includes(a)))
    })
  }
  function reorder(from: Tab, to: Tab) {
    edit((p) => {
      const i = p.tabs.indexOf(from),
        j = p.tabs.indexOf(to)
      if (i < 0 || j < 0 || !!p.pinned?.includes(from) !== !!p.pinned?.includes(to)) return
      p.tabs.splice(i, 1)
      p.tabs.splice(j, 0, from)
    })
  }
  const openRun = (id: string) => setPreview({ id, fromSearch: false })
  function pick(hit: Hit) {
    if (hit.runId) {
      after()
      setPreview({ id: hit.runId, fromSearch: true })
      return
    }
    if (hit.matrixCell) focus({ ...hit.matrixCell, source: hit.source })
    if (hit.venue || hit.submissionField)
      openSubmission({ venue: hit.venue, submissionField: hit.submissionField })
    if (hit.submitted && hit.review?.submissionId)
      setSubmitted({ id: hit.review.submissionId, blockId: hit.submittedBlockId })
    if (hit.planId || hit.comparisonId)
      edit((p) => {
        if (hit.planId) p.planId = hit.planId
        if (hit.comparisonId && !p.comparisonIds?.includes(hit.comparisonId))
          p.comparisonIds = [...(p.comparisonIds ?? []), hit.comparisonId]
      })
    const candidate = project.candidates?.find((c) => c.id === hit.candidateId)
    const passage = hit.passage
    move(
      {
        tab: hit.tab,
        ...(candidate || hit.comparisonId
          ? { libraryTopic: '', libraryFilter: 'all' as const, filter: candidate?.title ?? '', offset: 0 }
          : {}),
        focus: hit.matrixCell ? undefined : hit.source,
        review: hit.review,
        draftId: hit.draftId,
        noteId: hit.noteId,
        noteFilter: hit.noteId ? '' : undefined,
        cursor: passage && { blockId: passage.blockId, offset: passage.offset },
        returnTo: !hit.matrixCell && hit.source && hit.tab !== project.view ? project.view : undefined,
      },
      true,
      hit.fromRunId,
    )
    if (passage) {
      const { blockId, offset, length } = passage
      refreshEditor((x) => x + 1)
      requestAnimationFrame(() => {
        const area = document.getElementById(blockId)?.querySelector('textarea')
        area?.focus({ preventScroll: true })
        area?.setSelectionRange(offset, offset + length)
        area?.scrollIntoView({ block: 'center' })
      })
    }
  }
  const openSource = (source: Source) => {
    if (project.removedPapers?.some((item) => item.paper.id === source.paperId)) {
      restore(source)
      return
    }
    locate(source)
  }
  function confirmRestore() {
    if (!removedSource) return
    let ok = false
    edit((p) => {
      ok = !!restorePaper(p, removedSource.paperId)
    })
    restore(undefined)
    if (ok) locate(removedSource)
  }
  function locate(source: Source) {
    if (project.view === 'write' && project.split) {
      edit((p) => {
        p.split = viewFor(p, source)
      })
    } else go(paperTab(source.paperId), source)
  }
  const suspendSplit = () =>
    edit((p) => {
      if (p.split) {
        p.lastSplit = p.split
        delete p.split
      }
    })
  const toggleSplit = () => {
    if (project.split) {
      suspendSplit()
      return
    }
    const resume = project.lastSplit
    const split =
      project.view === 'write' && resume && project.papers.some((r) => r.id === resume.paperId)
        ? resume
        : viewFor(project)
    if (split) move({ tab: 'write', split }, true)
  }
  const returnTo = project.returnTo
  const returnFromSource = returnTo
    ? () => {
        if (project.history?.back.at(-1)?.tab === returnTo) visit('back')
        else go(returnTo)
      }
    : undefined
  return {
    go,
    resume: (place: Location) => move(place, true),
    suspendSplit,
    submitted: submitted?.id,
    submittedBlockId: submitted?.blockId,
    focusCell,
    onCellClosed: () => focus(undefined),
    submissionStart,
    clearStart: () => openSubmission(undefined),
    removedSource,
    confirmRestore,
    cancelRestore: () => restore(undefined),
    closeSubmitted: () => setSubmitted(undefined),
    goBack: () => visit('back'),
    goForward: () => visit('forward'),
    close,
    pin,
    reorder,
    reopen,
    toggleSplit,
    openSource,
    returnFromSource,
    noteId: project.noteId,
    pick,
    openRun,
    writeKey,
    closeRun: () => setPreview(undefined),
    fromSearch: preview?.fromSearch,
    run: project.runs.find((r) => r.id === preview?.id),
    setNoteId,
    back: !!project.history?.back.length,
    forward: !!project.history?.forward.length,
  }
}
