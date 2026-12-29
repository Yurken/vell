import { duplicateRunNames } from '../experiments/runNames'
import { useEffect, useState } from 'react'
import type { Project, Message, Source, WebExcerpt } from '../../shared/model'
import type { AnswerEvidence } from '../writing/answerEvidence'
import { verifyRunChoice, type CheckedRun } from './runEvidence'

import { anchorKey } from '../reader/annotations'

export function useCheckedRuns(project: Project, message: Message) {
  const { runs: records } = project
  const choices = message.runChoices
  const [verified, store] = useState<{
    records: Project['runs']
    choices: Message['runChoices']
    matches: Map<string, CheckedRun>
  }>()
  useEffect(() => {
    if (!choices?.length) return
    let disposed = false
    const byId = new Map(records.map((r) => [r.id, r]))
    void Promise.all(choices.map((c) => verifyRunChoice(c, byId.get(c.id)))).then((values) => {
      if (disposed) return
      const matches = new Map<string, CheckedRun>()
      for (const checked of values) if (checked) matches.set(checked.id, checked)
      store({ records, choices, matches })
    })
    return () => {
      disposed = true
    }
  }, [choices, records])
  const current =
    verified && verified.records === records && verified.choices === choices ? verified.matches : undefined
  const loading = !!choices?.length && !current
  const lookup = new Map(records.map((r) => [r.id, r]))
  return { current, choices, loading, lookup }
}

export function useAnswerEvidence(project: Project, message: Message) {
  const [sources, selectSources] = useState<Source[]>([])
  const [web, selectWeb] = useState<WebExcerpt>()
  const [runs, selectRuns] = useState<CheckedRun[]>([])
  const { current, choices, loading, lookup } = useCheckedRuns(project, message)
  const anchors = new Set(sources.map(anchorKey))
  const names = duplicateRunNames(project.runs)
  const selected = new Set(runs.map((r) => r.id))
  const papers = new Map(project.papers.map((p) => [p.id, p.title]))
  const changed =
    sources.some((s) => !papers.has(s.paperId)) || runs.some((r) => current?.get(r.id)?.state !== r.state)
  const evidence: AnswerEvidence = { projectId: project.id, messageId: message.id, sources, web, runs }
  return {
    loading,
    changed,
    evidence,
    papers,
    count: sources.length + runs.length + Number(!!web),
    none: () => {
      selectSources([])
      selectWeb(undefined)
      selectRuns([])
    },
    selectedSource: (source: Source) => anchors.has(anchorKey(source)),
    chooseSource: (source: Source) => {
      const key = anchorKey(source)
      selectSources(anchors.has(key) ? sources.filter((s) => anchorKey(s) !== key) : [...sources, source])
    },
    chooseWeb: selectWeb,
    experiments: choices?.map(({ id }, i) => {
      const verified = current?.get(id)
      const record = verified && lookup.get(id)
      const checked = selected.has(id)
      return {
        id,
        checked,
        disabled: !checked && !record,
        title: record ? (names.get(id) ?? record.name) : '实验 ' + (i + 1),
        value: record?.result ?? (loading ? '正在核对…' : '记录已更改或移除'),
        toggle: () =>
          selectRuns(checked ? runs.filter((r) => r.id !== id) : verified ? [...runs, verified] : runs),
      }
    }),
  }
}
