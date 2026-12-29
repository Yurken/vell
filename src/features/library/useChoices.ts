import type { ResultsPosition } from './discoveryResume'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { citationKey, previewRecords, type ImportRow } from './records'
import { addSelection, inScope, markRead } from './feedScope'
import { feedOf } from './savedSearches'
import type { LibraryProps } from './shared'
import type { Citation, DiscoveryFeed, DiscoveryScope } from './types'

export type ChoicesProps = Pick<LibraryProps, 'project' | 'edit' | 'notify'> & {
  onClose: () => void
  records: Citation[]
  local: boolean
  continuePair?: boolean
  resume?: ResultsPosition
  initialSelection?: string[]
  previous?: Set<string>
  onSelection?: (ids: string[]) => void
  feed?: DiscoveryFeed
} & (
    | { go: LibraryProps['go']; onCancel?: never }
    | { go?: never; onCancel: () => void; local: true; feed?: never }
  )

export function useChoices({
  records,
  project,
  edit,
  local,
  continuePair,
  initialSelection,
  resume,
  previous,
  feed,
  onSelection,
  onClose,
  go,
  notify,
}: ChoicesProps) {
  const rows = useMemo(() => previewRecords(project, records, !!feed), [project, records, feed])
  const [offset, setOffset] = useState(resume?.page ?? 0)
  const list = useRef<HTMLDivElement>(null)
  const top = useRef(resume?.top ?? 0)
  useLayoutEffect(() => {
    const node = list.current
    if (!node || !top.current) return
    // The parent opens its native dialog after child layout effects. A hidden
    // list has no scroll range until showModal() has run.
    queueMicrotask(() => {
      if (list.current === node) node.scrollTop = top.current
    })
  }, [])
  const [checked, setChecked] = useState(
    () =>
      resume?.picked ??
      (local
        ? rows.filter((r) => r.status === 'new').map((r) => citationKey(r.item))
        : (initialSelection ?? [])),
  )
  const unread = new Set(feed?.unread)
  const scope = feed?.scope ?? 'all'
  const visible = rows.filter((row) => inScope(row, scope, unread))
  const eligible = visible.filter((r) => r.status === 'new')
  const unreadHere = visible.map((r) => citationKey(r.item)).filter((id) => unread.has(id))
  const selected = new Set(feed?.picked ?? checked)
  const added = eligible.filter((r) => selected.has(citationKey(r.item)))
  const all = !!eligible.length && added.length === eligible.length
  const pages = Math.ceil(visible.length / 25)
  const page = Math.max(0, Math.min(Math.floor(feed?.page ?? offset), pages - 1))
  const arrivals = new Set<string>()
  if (previous) {
    for (const { item, status } of rows) {
      const id = citationKey(item)
      if (!previous.has(id) && status !== 'incomplete' && status !== 'duplicate') arrivals.add(id)
    }
  }
  function update(action: (state: DiscoveryFeed) => void) {
    if (!feed) return
    edit((p) => {
      const state = feedOf(p, feed.query)
      if (state) {
        p.activeSearch = state.query
        action(state)
      }
    })
  }
  function changeSelection(items: ImportRow[], checked: boolean) {
    const next = new Set(selected)
    for (const { item } of items) {
      if (checked) next.add(citationKey(item))
      else next.delete(citationKey(item))
    }
    if (feed)
      update((s) => {
        s.picked = [...next]
      })
    else {
      setChecked([...next])
      onSelection?.([...next])
    }
  }
  function add(compare: boolean) {
    let count = 0
    edit((p) => {
      count = addSelection(
        p,
        added.map((r) => r.item),
        compare,
        feed?.query,
      )
      if (count && continuePair && !compare && feed) {
        const current = feedOf(p, feed.query)
        if (current && (current.scope === 'new' || current.scope === 'unread')) current.scope = 'all'
      }
    })
    if (!count) {
      notify('文献已变更，请重新选择')
      return
    }
    notify('已加入 ' + count + ' 条书目')
    if (continuePair && !compare) return
    onClose()
    if (compare) go?.('matrix')
  }
  return {
    list,
    position: (key: string): ResultsPosition => ({
      page,
      top: list.current?.scrollTop ?? 0,
      picked: [...selected],
      key,
    }),
    rows,
    unread,
    visible,
    eligible,
    unreadHere,
    selected,
    added,
    all,
    arrivals,
    scope,
    pages,
    page,
    add,
    changeSelection,
    setScope: (value: DiscoveryScope) =>
      update((s) => {
        s.scope = value
        s.page = 0
      }),
    setPage: (value: number) =>
      feed
        ? update((s) => {
            s.page = value
          })
        : setOffset(value),
    read: (ids: string[], read = true) => update((s) => markRead(s, ids, read)),
  }
}
