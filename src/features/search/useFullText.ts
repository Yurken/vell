import { useEffect, useState } from 'react'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { findMatches, indexPage, sourceAt } from '../reader/shared'
import { database } from '../workspace/storage'
import { paperTab, type Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'

type State = { done: number; failed: number; hits: Hit[]; running: boolean }
const empty = { done: 0, failed: 0, hits: [], running: false }
const cap = 160

export function useFullText(p: Project, query: string) {
  const [state, set] = useState<State>(empty)
  const [stop, cancel] = useState(false)
  const ids = JSON.stringify(p.papers.map((f) => [f.id, f.title]))
  useEffect(() => {
    let ended = false,
      task: ReturnType<typeof getDocument> | undefined
    const papers = JSON.parse(ids) as [string, string][]
    const hits: Hit[] = []
    let done = 0,
      failed = 0
    const report = (running: boolean) => {
      if (!ended) set({ hits: [...hits], done, failed, running })
    }
    async function scan() {
      for (const [id, title] of papers) {
        if (ended || hits.length >= cap) break
        try {
          const bytes = await database.readPdf(id)
          if (ended) return
          const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href
          task = getDocument({
            data: new Uint8Array(bytes),
            isEvalSupported: false,
            cMapUrl: assets + 'cmaps/',
            cMapPacked: true,
            standardFontDataUrl: assets + 'standard_fonts/',
          })
          const pdf = await task.promise
          for (let i = 1; i <= pdf.numPages && hits.length < cap; i++) {
            if (ended) return
            const page = await pdf.getPage(i)
            const text = indexPage((await page.getTextContent()).items).text
            const span = findMatches(text, query, 1)[0]
            page.cleanup()
            if (!span) continue
            const source = sourceAt(id, i, text, span)
            if (!source) continue
            const excerpt = text.slice(Math.max(0, span.start - 12), span.end + 32).replace(/\s+/gu, ' ')
            hits.push({ title: excerpt, category: title + ' · 第 ' + i + ' 页', source, tab: paperTab(id) })
            if (hits.length === 1 || hits.length % 12 === 0) report(true)
          }
        } catch {
          failed++
        } finally {
          if (!ended) {
            await task?.destroy().catch(() => {})
            task = undefined
          }
        }
        done++
        report(true)
      }
      report(false)
    }
    if (!query.trim()) {
      set(empty)
      return
    }
    if (stop) {
      set((s) => ({ ...s, running: false }))
      return
    }
    report(true)
    const timer = setTimeout(() => void scan(), 260)
    return () => {
      ended = true
      clearTimeout(timer)
      void task?.destroy().catch(() => {})
    }
  }, [query, ids, stop])
  return { ...state, cap, stop: () => cancel(true), resume: () => cancel(false) }
}
