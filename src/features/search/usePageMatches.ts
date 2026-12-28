import { useEffect, useState, useRef } from 'react'
import type { IndexedPaper } from './useFullText'
import { exactPages, type Passage } from './corpus'

export const cap = 160
export function usePageMatches(papers: IndexedPaper[], query: string) {
  const [items, set] = useState<Passage[]>([])
  const [running, busy] = useState(false)
  const worker = useRef<Worker | undefined>(undefined)
  const key = useRef(0)
  useEffect(() => {
    if (!papers.length) return
    try {
      const w = new Worker(new URL('./pageWorker.ts', import.meta.url), { type: 'module' })
      worker.current = w
      w.postMessage({ papers })
      return () => {
        w.terminate()
        worker.current = undefined
      }
    } catch {
      worker.current = undefined
    }
  }, [papers])
  useEffect(() => {
    const seq = ++key.current
    const w = worker.current
    set([])
    if (!query.trim() || !papers.length) {
      busy(false)
      return
    }
    busy(true)
    const done = (items: Passage[]) => {
      if (seq === key.current) {
        set(items)
        busy(false)
      }
    }
    const fallback = () => done(exactPages(papers, query, cap))
    const t = setTimeout(() => {
      if (!w) return fallback()
      w.onmessage = (e) => {
        if (e.data.key === seq) done(e.data.items)
      }
      w.onerror = fallback
      w.postMessage({ key: seq, query, cap })
    }, 130)
    return () => {
      clearTimeout(t)
      if (w) {
        w.onmessage = null
        w.onerror = null
      }
    }
  }, [query, papers])
  return { items, running }
}
