import { useState } from 'react'
import { paperTab, uid } from '../../shared/model'
import { activePlanTarget, type EvidenceTarget } from '../research/planEvidence'
import { addIndependent, citationKey, hasPdf, type Entry, type ImportRow } from './records'
import { currentFeedRecord, planMatches, type PairRequest } from './planPair'
import { doiKey, sameCitation } from './citationIdentity'
import { feedOf } from './savedSearches'
import { markRead } from './feedScope'
import type { LibraryProps } from './shared'
import type { ResultsPosition } from './discoveryResume'

type Props = Pick<LibraryProps, 'project' | 'notify' | 'edit'> &
  Partial<Pick<LibraryProps, 'go'>> & {
    onClose: () => void
    target?: EvidenceTarget
    onOpenResult?: (id: string) => void
  }
type Context = { row: ImportRow; feed?: PairRequest['feed']; position: ResultsPosition }
type Choice = Context & { items: Entry[] }
type Pair = { request: PairRequest; position?: ResultsPosition }

function finishFeed(project: Props['project'], feed: PairRequest['feed']) {
  const data = feed && feedOf(project, feed.query)
  if (data && feed) {
    markRead(data, [feed.key])
    data.picked = data.picked?.filter((k) => k !== feed.key)
  }
}

export function usePlanDiscovery(
  { project, target, onOpenResult, onClose, go, notify, edit }: Props,
  stop: () => void,
  remember?: (paperId: string, position: ResultsPosition) => void,
) {
  const [pair, setPair] = useState<Pair>()
  const [choice, setChoice] = useState<Choice>()
  const valid = !target || activePlanTarget(project, target)
  function visit(id: string, position?: ResultsPosition) {
    setPair(undefined)
    setChoice(undefined)
    if (!go) return
    stop()
    if (!target && position) remember?.(id, position)
    onOpenResult?.(id)
    onClose()
    go(paperTab(id))
  }
  function selectEntry(item: Entry, context?: Context) {
    const incoming = context?.row.item
    const feed = context?.feed
    if (
      !valid ||
      (incoming &&
        (!currentFeedRecord(project, feed, incoming) ||
          !planMatches(project, incoming).some(
            (option) => option.id === item.id && sameCitation(option, item),
          )))
    )
      return notify('检索结果或书目已变化，请重新选择。')
    if (hasPdf(item)) {
      if (project.papers.filter((p) => p.id === item.id).length !== 1)
        return notify('全文已变化，请重新选择。')
      if (feed && incoming) {
        let confirmed = false
        edit((p) => {
          if (
            currentFeedRecord(p, feed, incoming) &&
            p.papers.some((f) => f.id === item.id && sameCitation(f, item))
          ) {
            finishFeed(p, feed)
            confirmed = true
          }
        })
        if (!confirmed) return notify('关注结果已变化，请重新选择。')
      }
      visit(item.id, context?.position)
    } else
      setPair({
        request: { entry: item, incoming, target, projectId: project.id, feed },
        position: context?.position,
      })
  }
  function resolve(row: ImportRow, position: ResultsPosition, query?: string) {
    if (!valid) return
    const feed = query ? { query, key: citationKey(row.item) } : undefined
    const context = { row, feed, position }
    const items = planMatches(project, row.item)
    if (row.status === 'review' || items.length > 1) return setChoice({ ...context, items })
    if (items.length === 1) return selectEntry(items[0], context)
    if (row.status !== 'new') return notify('书目已变化，请重新选择。')
    setPair({
      request: {
        entry: { ...row.item, id: uid() },
        incoming: row.item,
        projectId: project.id,
        target,
        feed,
        fresh: true,
      },
      position,
    })
  }
  function separate() {
    if (!choice || choice.row.status !== 'review' || !valid) return
    const { row, feed } = choice
    let added = false
    edit((p) => {
      if (
        p.id !== project.id ||
        (target && !activePlanTarget(p, target)) ||
        !currentFeedRecord(p, feed, row.item)
      )
        return
      if (!addIndependent(p, row.item)) return
      finishFeed(p, feed)
      added = true
    })
    if (!added) return notify('书目已存在或结果已变化，请重新核对。')
    setChoice(undefined)
    notify('已独立保留书目')
  }
  const independent =
    choice &&
    choice.row.status === 'review' &&
    !choice.items.some(
      (item) =>
        sameCitation(item, choice.row.item) || (!!doiKey(item) && doiKey(item) === doiKey(choice.row.item)),
    )
  return {
    valid,
    select: (entry: Entry) => selectEntry(entry),
    selectMatch: (entry: Entry) => selectEntry(entry, choice),
    resolve,
    separate: independent ? separate : undefined,
    pair: pair?.request,
    choice,
    paired: go ? (id: string) => visit(id, pair?.position) : undefined,
    linked: () => {
      setChoice(undefined)
      setPair(undefined)
    },
    closePair: () => setPair(undefined),
    closeChoice: () => setChoice(undefined),
  }
}
