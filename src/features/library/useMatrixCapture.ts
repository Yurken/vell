import { useCallback, useMemo, useState } from 'react'
import type { Paper, Project, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { inBounds, previousCapture, rememberCapture, restoreCapture } from './matrixSession'

export function useMatrixCapture(project: Project, papers: Paper[], close: () => void, initial?: Source[]) {
  const [last, offer] = useState(() => (initial ? undefined : previousCapture(project)))
  const [draft, update] = useState(() => restoreCapture(papers, initial ?? [], last))
  const [omitted, skip] = useState(() => (initial?.length ?? 0) - draft.items.length)
  const [limit, warn] = useState(false)
  const [status, report] = useState(() => new Map<string, string>())
  const [jump, focus] = useState<{ source?: Source; key: number }>({ key: 0 })
  const current = useMemo(() => restoreCapture(papers, draft.items, draft), [papers, draft])
  const { items, pages, byPage } = current
  const paper = papers.find((p) => p.id === current.paperId)
  const keys = new Set(items.map(anchorKey))
  const resume = () => {
    if (!last) return
    const next = restoreCapture(papers, last.items, last)
    skip(last.items.length - next.items.length)
    update(next)
    focus((j) => ({ key: j.key + 1 }))
    offer(undefined)
  }
  function clear() {
    rememberCapture(project)
    offer(undefined)
    skip(0)
    warn(false)
    update({ ...current, items: [] })
  }
  function add(s: Source) {
    if (keys.has(anchorKey(s))) return
    const next = [...items, s]
    if (!inBounds(next)) {
      warn(true)
      return
    }
    warn(false)
    offer(undefined)
    update({ ...current, items: next })
  }
  function remove(s: Source) {
    warn(false)
    update({ ...current, items: items.filter((item) => anchorKey(item) !== anchorKey(s)) })
  }
  function choose(id: string) {
    focus((j) => ({ key: j.key + 1 }))
    update({ ...current, paperId: id })
  }
  function locate(source: Source) {
    focus((j) => ({ source, key: j.key + 1 }))
    update({
      ...current,
      byPage: true,
      paperId: source.paperId,
      pages: new Map(pages).set(source.paperId, source.page),
    })
  }
  const onPage = useCallback((id: string, n: number) => {
    update((prev) => (prev.pages.get(id) === n ? prev : { ...prev, pages: new Map(prev.pages).set(id, n) }))
  }, [])
  const onStatus = useCallback((id: string, value: string) => {
    report((prev) => (prev.get(id) === value ? prev : new Map(prev).set(id, value)))
  }, [])
  function dismiss() {
    // Merely opening a fresh sheet must not erase the previous selection.
    rememberCapture(project, last?.items.length ? last : current)
    close()
  }
  function finish() {
    rememberCapture(project)
    close()
  }
  return {
    paper,
    choose,
    items,
    keys,
    byPage,
    read: (byPage: boolean) => update({ ...current, byPage }),
    pages,
    status,
    onPage,
    onStatus,
    jump,
    locate,
    remove,
    add,
    limit,
    previous: last?.items.length ?? 0,
    resume,
    clear,
    dismiss,
    finish,
    skipped: omitted + draft.items.length - items.length,
  }
}
