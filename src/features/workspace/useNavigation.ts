import { passageTarget } from './passageTarget'
import { focusPassage } from '../writing/focusPassage'
import { visitRun, selectNote, changeLocation, followHistory } from './edits'
import { isLatestRun } from './recentRuns'
import { useSplit } from './useSplit'
import { parkedSplit } from './splitState'
import { useSourceNavigation } from './useSourceNavigation'
import { useState, useCallback } from 'react'
import { currentLocation, type Hit, type Location } from './shared'
import type { Project, EditProject, Tab, Go } from '../../shared/model'
import { paperTab, type Source } from '../../shared/model'

export function useNavigation(project: Project, edit: EditProject, after: () => void) {
  const [study, openStudy] = useState<{ id: string; paperId: string; page?: number }>()
  const [preview, setPreview] = useState<{ id: string; fromSearch: boolean; match?: Hit['runMatch'] }>()
  const [focusCell, focus] = useState<NonNullable<Hit['matrixCell']> & { source?: Source }>()
  const [submissionStart, openSubmission] = useState<Pick<Hit, 'venue' | 'submissionField' | 'checkItemId'>>()
  const [submitted, setSubmitted] = useState<{ id: string; blockId?: string }>()
  const [historyKey, restoreHistory] = useState(0)
  const [texTarget, setTexTarget] = useState<Hit['texMatch']>()
  const [noteTarget, setNoteTarget] = useState<Hit['noteMatch']>()
  const [writeKey, refreshEditor] = useState(0)
  const setNoteId = useCallback((id?: string) => edit(selectNote(id)), [edit])
  const move = useCallback(
    (to: Location, force = false, fromRunId?: string) => {
      if (force || project.view !== to.tab || to.focus) {
        const from = currentLocation(project)
        if (fromRunId) from.runId = fromRunId
        // A plan or question can be opened from the bottom of the overview itself.
        // History entries carry their own scroll offset and selected plan.
        if (to.tab === 'home' && to.offset === undefined) {
          to = { ...to, offset: 0 }
          if (project.view === 'home') restoreHistory((n) => n + 1)
        }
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
  const activate = useCallback(
    (tab: Tab) => {
      if (tab === 'write' && project.view !== 'write') move({ tab, split: parkedSplit(project) })
      else go(tab)
    },
    [project, move, go],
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
  function showRun(id: string, fromSearch: boolean, match?: Hit['runMatch']) {
    if (!project.runs.some((r) => r.id === id)) return
    if (!isLatestRun(project, id)) edit(visitRun(id))
    setPreview({ id, fromSearch, match })
  }
  const openRun = (id: string) => showRun(id, false)
  function pick(hit: Hit) {
    if (hit.studyId) {
      const paper = project.papers.find((f) => paperTab(f.id) === hit.tab)
      if (paper?.studies?.some((s) => s.id === hit.studyId && s.paperId === paper.id)) {
        openStudy({
          id: hit.studyId,
          paperId: paper.id,
          page: hit.source?.paperId === paper.id ? hit.source.page : undefined,
        })
        if (project.split?.paperId === paper.id || project.view === hit.tab) after()
        else move({ tab: hit.tab }, true, hit.fromRunId)
      }
      return
    }
    if (hit.runId) {
      after()
      showRun(hit.runId, true, hit.runMatch)
      return
    }
    if (hit.matrixCell) focus({ ...hit.matrixCell, source: hit.source })
    if (hit.venue || hit.submissionField || hit.checkItemId)
      openSubmission({ venue: hit.venue, submissionField: hit.submissionField, checkItemId: hit.checkItemId })
    if (hit.submitted && hit.review?.submissionId)
      setSubmitted({ id: hit.review.submissionId, blockId: hit.submittedBlockId })
    if (hit.comparisonId)
      edit((p) => {
        if (hit.comparisonId && !p.comparisonIds?.includes(hit.comparisonId))
          p.comparisonIds = [...(p.comparisonIds ?? []), hit.comparisonId]
      })
    const candidate = project.candidates?.find((c) => c.id === hit.candidateId)
    const passage = hit.passage
    const target = passageTarget(project, hit)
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
        ...(hit.plotId && { plotId: hit.plotId }),
        ...(hit.mindMapId && { mindMapId: hit.mindMapId, mindNodeId: hit.mindNodeId }),
        draftId: hit.draftId,
        noteId: hit.noteId,
        noteFilter: hit.noteId ? '' : undefined,
        cursor: target?.cursor,
        returnTo: !hit.matrixCell && hit.source && hit.tab !== project.view ? project.view : undefined,
      },
      true,
      hit.fromRunId,
    )
    if (hit.texMatch) setTexTarget(hit.texMatch)
    if (hit.noteMatch) setNoteTarget(hit.noteMatch)
    if (passage) {
      refreshEditor((x) => x + 1)
      focusPassage(passage.blockId, passage, target?.text)
    }
  }
  const sources = useSourceNavigation(project, edit, move, openRun, after)
  const returnTo = project.returnTo
  const returnFromSource = returnTo
    ? () => {
        if (project.history?.back.at(-1)?.tab === returnTo) visit('back')
        else go(returnTo)
      }
    : undefined
  return {
    go,
    activate,
    resume: (place: Location) => {
      move(place, true)
      if (place.runId) showRun(place.runId, true)
    },
    ...split,
    study,
    consumedStudy: () => openStudy(undefined),
    submitted: submitted?.id,
    submittedBlockId: submitted?.blockId,
    focusCell,
    onCellClosed: () => focus(undefined),
    submissionStart,
    clearStart: () => openSubmission(undefined),
    ...sources,
    closeSubmitted: () => setSubmitted(undefined),
    goBack: () => visit('back'),
    goForward: () => visit('forward'),
    returnFromSource,
    noteId: project.noteId,
    noteTarget,
    consumedNoteTarget: () => setNoteTarget(undefined),
    pick,
    openRun,
    writeKey,
    texTarget,
    consumedTexTarget: () => setTexTarget(undefined),
    historyKey,
    closeRun: () => setPreview(undefined),
    fromSearch: preview?.fromSearch,
    runMatch: preview?.match,
    run: project.runs.find((r) => r.id === preview?.id),
    setNoteId,
    back: !!project.history?.back.length,
    forward: !!project.history?.forward.length,
  }
}
