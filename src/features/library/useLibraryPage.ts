import { useLayoutEffect, useRef } from 'react'
import { setLibraryPage, setLibraryPageSize } from '../workspace/edits'
import type { Entry } from './records'
import type { LibraryProps } from './shared'
import { isLibraryPageSize, pageOf, perPage } from './pagination'

export function useLibraryPage(items: Entry[], tab: 'papers' | 'matrix', { project, edit }: LibraryProps) {
  const first = project.libraryPage?.[tab]
  const preferred = project.libraryPage?.size
  const size = tab === 'papers' && isLibraryPageSize(preferred) ? preferred : perPage
  const { visible, page } = pageOf(items, first, (e) => e.id, size)
  const host = useRef<HTMLDivElement>(null)
  const reposition = useRef<{ id: string; offset: number; atTop: boolean } | null>(null)
  function changeSize(next: number) {
    const root = host.current
    const scroll = root?.closest<HTMLElement>('#middle > .scroller')
    if (!root || !scroll || !isLibraryPageSize(next) || size === next) return
    const top = root.querySelector('.lib-scope')!.getBoundingClientRect().bottom
    const rows = Array.from(root.querySelectorAll(':scope > .lib-entry'))
    const index = rows.findIndex((row) => row.getBoundingClientRect().bottom > top)
    if (!visible[index]) return
    const id = visible[index].id
    reposition.current = {
      id,
      offset: rows[index].getBoundingClientRect().top - top,
      atTop: !scroll.scrollTop,
    }
    edit(setLibraryPageSize(next, id))
  }
  // Keep the same paper just below the sticky toolbar when the page boundary moves.
  useLayoutEffect(() => {
    const anchor = reposition.current
    if (!anchor) return
    reposition.current = null
    const root = host.current
    const scroll = root?.closest<HTMLElement>('#middle > .scroller')
    const index = visible.findIndex((item) => item.id === anchor.id)
    if (!root || !scroll || index < 0) return
    if (index === 0 && anchor.atTop) {
      scroll.scrollTop = 0
      return
    }
    const row = root.querySelectorAll(':scope > .lib-entry')[index]
    const height = root.querySelector('.lib-scope')!.getBoundingClientRect().height
    scroll.scrollTop +=
      row.getBoundingClientRect().top - scroll.getBoundingClientRect().top - height - anchor.offset
  }, [size, visible])
  const left = project.libraryPage?.left ?? 0
  useLayoutEffect(() => {
    if (tab !== 'matrix' || !host.current) return
    if (Math.abs(host.current.scrollLeft - left) > 1) host.current.scrollLeft = left
  }, [tab, left, page])
  function jump(index: number) {
    const id = items[index]?.id
    if (!id) return
    const scroll = host.current?.closest<HTMLElement>('#middle > .scroller')
    if (scroll) scroll.scrollTop = 0
    edit(setLibraryPage(tab, id))
  }
  function onScroll() {
    const x = host.current?.scrollLeft
    if (x !== undefined && Math.abs(x - left) > 1) edit(setLibraryPage('matrix', first, Math.max(0, x)))
  }
  return {
    visible,
    host,
    onScroll,
    pager: { count: items.length, page, jump, size, onSizeChange: tab === 'papers' ? changeSize : undefined },
  }
}
