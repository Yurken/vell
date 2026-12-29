import { rememberRun } from '../workspace/recentRuns'
import { useEffect, useState } from 'react'
import {
  uid,
  paperTab,
  type Project,
  type Source,
  type Go,
  type EditProject,
  type Prepare,
} from '../../shared/model'
import type { LibraryProps } from '../library/shared'
import type { RunInput } from '../experiments/shared'
import { activePlanTarget, type EvidenceTarget } from './planEvidence'
type PlanLookup = EvidenceTarget & { paperId: string }

export function usePlanLookup(
  p: Project,
  lookup: PlanLookup | undefined,
  setLookup: (next?: PlanLookup) => void,
) {
  const active =
    lookup &&
    activePlanTarget(p, lookup) &&
    (p.view === paperTab(lookup.paperId) || p.split?.paperId === lookup.paperId) &&
    p.papers.some((f) => f.id === lookup.paperId)
  useEffect(() => {
    if (lookup && !active) setLookup(undefined)
  }, [active, lookup, setLookup])
  return active ? lookup : undefined
}

export function useResearch(edit: EditProject, go: Go, notify: (s: string) => void, prepare: Prepare) {
  const [discovery, setDiscovery] = useState<LibraryProps['discover']>()
  const [lookup, setLookup] = useState<PlanLookup>()
  const [selected, setSelected] = useState<Source>()
  const [mapSource, setMapSource] = useState<Source>()
  const [plan, setPlan] = useState<Source>()
  const [recorded, record] = useState<RunInput>()
  function discover(query: string, initial?: EvidenceTarget) {
    const target = initial && structuredClone(initial)
    setLookup(undefined)
    // Scope the suggestion to the paper actually opened from this search.
    setDiscovery({
      id: uid(),
      query,
      target,
      onOpenResult: target ? (paperId) => setLookup({ ...target, paperId }) : undefined,
    })
    go('papers')
  }
  function dismissPlan() {
    setSelected(undefined)
    setPlan(undefined)
    setLookup(undefined)
  }
  function linked(returnToPlan: boolean) {
    dismissPlan()
    if (returnToPlan) go('home')
    notify('已关联计划依据')
  }
  function saveRun(input: RunInput) {
    const run = { id: uid(), created: Date.now(), ...input }
    edit((p) => {
      p.runs.unshift(run)
      rememberRun(p, run.id)
    })
    record(undefined)
    notify(run.status === '计划中' ? '已保存实验计划' : '已保存实验记录')
  }
  function action(source: Source, kind: 'plan' | 'experiment' | 'translate' | 'evidence' | 'mindmap') {
    setSelected(undefined)
    if (kind === 'mindmap') setMapSource(source)
    if (kind === 'plan') setPlan(source)
    if (kind === 'experiment')
      record({ name: '', config: '', result: '', log: '', reported: source.quote, source })
    if (kind === 'translate')
      prepare({
        prompt: '翻译选中的学术原文。保留原始数值、单位、引用编号与术语。',
        materials: [{ label: '原文 · 第 ' + source.page + ' 页', text: source.quote, source }],
      })
    if (kind === 'evidence') {
      edit((p) => {
        p.evidenceFilter = source.paperId
        p.evidenceQuery = ''
        p.evidenceTimeline = false
      })
      go('evidence')
    }
  }
  return {
    discovery,
    discover,
    consumed: () => setDiscovery(undefined),
    selected,
    setSelected,
    mapSource,
    closeMap: () => setMapSource(undefined),
    openMap: () => {
      setMapSource(undefined)
      go('mindmap')
    },
    plan,
    lookup,
    setLookup,
    dismissPlan,
    linked,
    recorded,
    record,
    saveRun,
    action,
  }
}
