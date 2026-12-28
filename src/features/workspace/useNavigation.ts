import { selectNote, changeLocation, followHistory } from './edits'
import { useSplit } from './useSplit'
import { restorePaper } from '../library/removal'
import { useEffect, useState, useCallback } from 'react'
import { currentLocation, type Hit, type Location } from './shared'
import type { Project, EditProject, Tab, Go } from '../../shared/model'
import { paperTab, type Source } from '../../shared/model'

export function useNavigation(project: Project, edit: EditProject, after: () => void) {
  const [study, openStudy] = useState<{ id: string; paperId: string }>()
  const [preview, setPreview] = useState<{ id: string; fromSearch: boolean }>()
  const [focusCell, focus] = useState<NonNullable<Hit['matrixCell']> & { source?: Source }>()
  const [submissionStart, openSubmission] = useState<Pick<Hit, 'venue' | 'submissionField'>>()
  const [removedSource, restore] = useState<Source>()
  const [submitted, setSubmitted] = useState<{ id: string; blockId?: string }>()
  const [historyKey, restoreHistory] = useState(0)
  const [writeKey, refreshEditor] = useState(0)
  const setNoteId = useCallback((id?: string) => edit(selectNote(id)), [edit])
  const move = useCallback(
    (to: Location, force = false, fromRunId?: string) => {
      if (force || project.view !== to.tab || to.focus) {
        const from = currentLocation(project)
        if (fromRunId) from.runId = fromRunId
        edit(changeLocation(to, from))
      }
      after()
    },
    [project, edit, after],
  )
  const split = useSplit(project, edit, move)
  const go: Go = useCallback(
    (tab, focus) => move({ tab, focus, returnTo: focus && tab !== project.view ? project.view : undefined }),
    [move, project.view],
  )
  const visit = (direction: 'back' | 'forward') => {
    let target: Location | undefined
    edit(
      followHistory(direction, (place) => {
        target = place
      }),
    )
    if (target) {
      restoreHistory((n) => n + 1)
      if (target.tab === 'write' && project.view === 'write' && target.cursor?.blockId)
        refreshEditor((n) => n + 1)
      if (target.runId) setPreview({ id: target.runId, fromSearch: true })
    }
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
    if (hit.studyId) {
      const paper = project.papers.find((f) => paperTab(f.id) === hit.tab)
      if (paper?.studies?.some((s) => s.id === hit.studyId && s.paperId === paper.id)) {
        openStudy({ id: hit.studyId, paperId: paper.id })
        if (project.split?.paperId === paper.id || project.view === hit.tab) after()
        else move({ tab: hit.tab }, true)
      }
      return
    }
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
    if (hit.comparisonId)
      edit((p) => {
        if (hit.comparisonId && !p.comparisonIds?.includes(hit.comparisonId))
          p.comparisonIds = [...(p.comparisonIds ?? []), hit.comparisonId]
      })
    const candidate = project.candidates?.find((c) => c.id === hit.candidateId)
    const passage = hit.passage
    move(
      {
        tab: hit.tab,
        split: hit.tab === 'write' && project.view === 'write' ? project.split : undefined,
        ...(candidate || hit.comparisonId
          ? { libraryTopic: '', libraryFilter: 'all' as const, filter: candidate?.title ?? '', offset: 0 }
          : {}),
        focus: hit.matrixCell ? undefined : hit.source,
        review: hit.review,
        ...(hit.planId ? { planId: hit.planId } : {}),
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
    if (project.view === 'write' && project.split) split.showInSplit(source)
    else go(paperTab(source.paperId), source)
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
    ...split,
    study,
    consumedStudy: () => openStudy(undefined),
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
    openSource,
    returnFromSource,
    noteId: project.noteId,
    pick,
    openRun,
    writeKey,
    historyKey,
    closeRun: () => setPreview(undefined),
    fromSearch: preview?.fromSearch,
    run: project.runs.find((r) => r.id === preview?.id),
    setNoteId,
    back: !!project.history?.back.length,
    forward: !!project.history?.forward.length,
  }
}
