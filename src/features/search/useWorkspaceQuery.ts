import { useEffect, useState } from 'react'
import type { Project } from '../../shared/model'
import {
  workspaceSearch,
  type WorkspacePage,
  type WorkspaceQuery,
  type WorkspaceResult,
} from './workspaceSearch'
import { useSearchCursor } from './useSearchCursor'

export function useWorkspaceQuery(
  projects: Project[],
  initial: WorkspaceQuery,
  disabled: (row: WorkspaceResult) => boolean,
) {
  const [query, setQuery] = useState(initial.query)
  const [last, setLast] = useState<{ query: string; projects: Project[]; page: WorkspacePage }>()
  const page = last?.projects === projects && last.query === query ? last.page : undefined
  const cursor = useSearchCursor(page?.items ?? [], initial, (row) => row.key, disabled, !page)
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
  function update(text: string) {
    cursor.resetCursor()
    setQuery(text)
  }
  return { query, update, page, ...cursor }
}
