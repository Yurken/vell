import { useEffect, useState } from 'react'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { indexPage } from '../reader/shared'
import { database } from '../workspace/storage'
import type { Project } from '../../shared/model'
import { cacheEpoch, cachedPages, storePages } from './cache'

export type IndexedPaper = { id: string; title: string; pages: string[] }
type State = {
  scope?: string
  papers: IndexedPaper[]
  done: number
  failed: number
  running: boolean
  reused: number
  blank: number
  limited: boolean
}
const empty: State = { papers: [], done: 0, failed: 0, running: false, reused: 0, blank: 0, limited: false }
const maxText = 24 * 1024 ** 2

async function readOriginal(id: string, signal: AbortSignal) {
  const version = cacheEpoch()
  const cached = await cachedPages(id)
  if (cached) return { pages: cached, reused: true }
  if (signal.aborted) return
  const bytes = await database.readPdf(id)
  if (signal.aborted) return
  const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href
  const task = getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
  })
  const stop = () => void task.destroy().catch(() => {})
  signal.addEventListener('abort', stop, { once: true })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    let size = 0
    for (let i = 1; i <= pdf.numPages; i++) {
      if (signal.aborted) return
      const page = await pdf.getPage(i)
      const text = indexPage((await page.getTextContent()).items).text
      page.cleanup()
      size += text.length
      if (size > maxText) throw Error('单篇文献过长')
      pages.push(text)
    }
    if (signal.aborted) return
    await storePages(id, pages, version)
    return { pages, reused: false }
  } finally {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted) await task.destroy().catch(() => {})
  }
}

// Parsing depends on the selected originals, never on the query being typed.
export function useFullText(p: Project, enabled: boolean, selected: string, paused = false) {
  const [state, set] = useState<State>(empty)
  const [stopped, cancel] = useState(paused)
  const ids = JSON.stringify(
    p.papers.filter((f) => !selected || f.id === selected).map((f) => [f.id, f.title]),
  )
  useEffect(() => {
    if (!enabled) {
      set(empty)
      return
    }
    if (stopped) {
      set((s) => ({ ...s, running: false }))
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const list = JSON.parse(ids) as [string, string][]
    const progress = { ...empty, scope: ids, running: true, papers: [] as IndexedPaper[] }
    let size = 0
    function publish() {
      if (!signal.aborted) set({ ...progress, papers: [...progress.papers] })
    }
    async function scan() {
      for (const [id, title] of list) {
        if (signal.aborted) break
        try {
          const result = await readOriginal(id, signal)
          if (!result || signal.aborted) break
          for (const text of result.pages) size += text.length
          if (size > maxText) {
            progress.limited = true
            break
          }
          if (result.reused) progress.reused++
          if (!result.pages.some((t) => t.trim())) progress.blank++
          progress.papers.push({ id, title, pages: result.pages })
        } catch {
          progress.failed++
        }
        progress.done++
        if (progress.done <= 2 || progress.done % 5 === 0) publish()
      }
      progress.running = false
      publish()
    }
    publish()
    const timer = setTimeout(() => void scan(), 160)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [enabled, ids, stopped])
  const current = enabled && state.scope === ids ? state : { ...empty, running: enabled && !stopped }
  return { ...current, stopped, stop: () => cancel(true), resume: () => cancel(false) }
}
