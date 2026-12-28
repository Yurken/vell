import { useLayoutEffect, useRef } from 'react'
import { setLibraryPage } from '../workspace/edits'
import type { Entry } from './records'
import type { LibraryProps } from './shared'
import { pageOf } from './pagination'

export function useLibraryPage(items: Entry[], tab: 'papers' | 'matrix', { project, edit }: LibraryProps) {
  const first = project.libraryPage?.[tab]
  const { visible, page } = pageOf(items, first, (e) => e.id)
  const host = useRef<HTMLDivElement>(null)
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
  return { visible, host, onScroll, pager: { count: items.length, page, jump } }
}
