import { useEffect, useRef, useState } from 'react'
import { useLatest } from './useLatest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Match } from './shared'
import { findMatches, indexPage } from './shared'

const MAX_MATCHES = 5000
const textCache = new WeakMap<PDFDocumentProxy, Map<number, string>>()

async function getText(doc: PDFDocumentProxy, page: number) {
  const pages = textCache.get(doc) ?? new Map<number, string>()
  textCache.set(doc, pages)
  if (pages.has(page)) return pages.get(page)!
  const pdfPage = await doc.getPage(page)
  const text = indexPage((await pdfPage.getTextContent()).items).text
  if (pages.size >= 300) pages.delete(pages.keys().next().value!)
  pages.set(page, text)
  return text
}

export function usePdfFind(pdf: PDFDocumentProxy, page: number, onPage: (page: number) => void) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Match[]>([])
  const [index, setIndex] = useState(0)
  const [scanning, setScanning] = useState(false)
  const [failed, setFailed] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const startAt = useLatest(page)
  const go = useLatest(onPage)

  useEffect(() => {
    if (!open || !query.trim()) return
    let stopped = false
    const matches: Match[] = []
    async function scan() {
      const start = startAt.current
      for (let i = 0; i < pdf.numPages && matches.length < MAX_MATCHES; i++) {
        const n = ((start - 1 + i) % pdf.numPages) + 1
        let text: string
        try {
          text = await getText(pdf, n)
        } catch {
          if (stopped) return
          setFailed((count) => count + 1)
          continue
        }
        if (stopped) return
        for (const span of findMatches(text, query, MAX_MATCHES - matches.length)) {
          matches.push({ page: n, ...span })
          if (matches.length === 1) {
            setHits([...matches])
            if (n !== startAt.current) go.current(n)
          }
        }
        // Cached long documents must still yield for keyboard input and cancellation.
        if (i % 20 === 19) {
          setHits([...matches])
          await new Promise((resolve) => setTimeout(resolve, 0))
          if (stopped) return
        }
      }
      if (!stopped) {
        setHits(matches)
        setScanning(false)
      }
    }
    const timer = setTimeout(() => void scan(), 180)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [pdf, open, query, startAt, go])

  function change(value: string) {
    if (value === query) return
    setQuery(value)
    setFailed(0)
    setIndex(0)
    setHits([])
    setScanning(!!value.trim())
  }

  function step(delta: number) {
    if (!hits.length) return
    const next = (index + delta + hits.length) % hits.length
    setIndex(next)
    if (hits[next].page !== page) onPage(hits[next].page)
  }

  function show() {
    setOpen(true)
    requestAnimationFrame(() => input.current?.select())
  }

  function close() {
    setOpen(false)
    change('')
  }

  const status = !query.trim()
    ? ''
    : !hits.length
      ? scanning
        ? '查找中'
        : '无匹配'
      : index + 1 + ' / ' + hits.length + (scanning || hits.length === MAX_MATCHES ? '+' : '')
  return { open, input, query, status, failed, match: hits[index], change, show, close, step }
}

export type FindState = ReturnType<typeof usePdfFind>
