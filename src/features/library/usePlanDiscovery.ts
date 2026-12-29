import { useState } from 'react'
import { paperTab, uid } from '../../shared/model'
import { activePlanTarget, type EvidenceTarget } from '../research/planEvidence'
import { citationKey, hasPdf, type Entry, type ImportRow } from './records'
import { planMatches, type PairRequest } from './planPair'
import type { LibraryProps } from './shared'

type Props = Pick<LibraryProps, 'project' | 'notify' | 'go'> & {
  onClose: () => void
  target?: EvidenceTarget
  onOpenResult?: (id: string) => void
}
type Choice = { items: Entry[]; feed?: PairRequest['feed'] }

export function usePlanDiscovery(
  { project, target, onOpenResult, onClose, go, notify }: Props,
  stop: () => void,
) {
  const [pair, setPair] = useState<PairRequest>()
  const [choice, setChoice] = useState<Choice>()
  const valid = !target || activePlanTarget(project, target)
  function visit(id: string) {
    stop()
    onOpenResult?.(id)
    onClose()
    go(paperTab(id))
  }
  function openPaper(id: string) {
    if (!valid || project.papers.filter((f) => f.id === id).length !== 1)
      return notify('计划或全文已变更，请重新选择。')
    visit(id)
  }
  function selectEntry(item: Entry, feed?: PairRequest['feed']) {
    setChoice(undefined)
    if (hasPdf(item)) openPaper(item.id)
    else setPair({ entry: item, target, projectId: project.id, feed })
  }
  function resolve(row: ImportRow, query?: string) {
    if (!target || !valid) return
    const feed = query ? { query, key: citationKey(row.item) } : undefined
    const items = planMatches(project, row.item)
    if (items.length > 1) return setChoice({ items, feed })
    if (items.length === 1) return selectEntry(items[0], feed)
    if (row.status !== 'new') return notify('书目已变更，请重新选择。')
    setPair({ entry: { ...row.item, id: uid() }, projectId: project.id, target, feed, fresh: true })
  }
  return {
    valid,
    openPaper,
    select: selectEntry,
    resolve: target ? resolve : undefined,
    pair,
    choice,
    paired: visit,
    close: () => {
      setPair(undefined)
      setChoice(undefined)
    },
  }
}
