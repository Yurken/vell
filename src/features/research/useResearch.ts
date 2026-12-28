import { useState } from 'react'
import { uid, type Source, type Go, type EditProject, type Prepare } from '../../shared/model'
import type { RunInput } from '../experiments/shared'
export function useResearch(edit: EditProject, go: Go, notify: (s: string) => void, prepare: Prepare) {
  const [discovery, setDiscovery] = useState<{ id: string; query: string }>()
  const [selected, setSelected] = useState<Source>()
  const [plan, setPlan] = useState<Source>()
  const [recorded, record] = useState<RunInput>()
  function discover(query: string) {
    setDiscovery({ id: uid(), query })
    go('papers')
  }
  function saveRun(input: RunInput) {
    const run = { id: uid(), created: Date.now(), ...input }
    edit((p) => {
      p.runs.unshift(run)
    })
    record(undefined)
    notify('已保存实验记录')
  }
  function action(source: Source, kind: 'plan' | 'experiment' | 'translate' | 'evidence') {
    setSelected(undefined)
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
    plan,
    setPlan,
    recorded,
    record,
    saveRun,
    action,
  }
}
