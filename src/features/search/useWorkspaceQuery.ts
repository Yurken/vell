import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Project } from '../../shared/model'
import { workspaceSearch, type WorkspacePage, type WorkspaceQuery } from './workspaceSearch'

export function useWorkspaceQuery(projects: Project[], initial: WorkspaceQuery) {
  const [query, setQuery] = useState(initial.query)
  const [current, choose] = useState(initial.current)
  const list = useRef<HTMLDivElement>(null)
  const restore = useRef(initial.top)
  const [last, setLast] = useState<{ query: string; projects: Project[]; page: WorkspacePage }>()
  const page = last?.projects === projects && last.query === query ? last.page : undefined
  useEffect(() => {
    const scan = workspaceSearch(projects, query)
    function read() {
      const deadline = performance.now() + 6
      do {
        const next = scan.next()
        if (next.done) {
          setLast({ query, projects, page: next.value })
          return
        }
      } while (performance.now() < deadline)
      timer = window.setTimeout(read, 0)
    }
    let timer = window.setTimeout(read, query.trim() ? 110 : 0)
    return () => window.clearTimeout(timer)
  }, [projects, query])
  useLayoutEffect(() => {
    if (!page || !list.current || !restore.current) return
    list.current.scrollTop = restore.current
    restore.current = 0
  }, [page])
  function update(text: string) {
    choose(undefined)
    setQuery(text)
    restore.current = 0
    if (list.current) list.current.scrollTop = 0
  }
  function move(step: number) {
    if (!page?.items.length) return
    const index = page.items.findIndex((row) => row.key === current)
    const next =
      index < 0
        ? step > 0
          ? 0
          : page.items.length - 1
        : (index + step + page.items.length) % page.items.length
    choose(page.items[next].key)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return { query, current, update, move, list, page }
}
