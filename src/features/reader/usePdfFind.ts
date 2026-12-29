import { useEffect, useMemo, useRef, useState } from 'react'
import { useLatest } from '../../shared/useLatest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { type FindHit, type ReaderProps, searchablePage, findInPage, boundaryHit, indexPage } from './shared'
import { findAnnotations, hitIndex, hitKey, orderedHits, type FindCursor } from './findAnnotations'

const MAX_MATCHES = 5000
const textCache = new WeakMap<PDFDocumentProxy, Map<number, string>>()

export async function getText(doc: PDFDocumentProxy, page: number) {
  const pages = textCache.get(doc) ?? new Map<number, string>()
  textCache.set(doc, pages)
  if (pages.has(page)) return pages.get(page)!
  const pdfPage = await doc.getPage(page)
  const text = indexPage((await pdfPage.getTextContent()).items).text
  if (pages.size >= 300) pages.delete(pages.keys().next().value!)
  pages.set(page, text)
  return text
}

export function usePdfFind(
  pdf: PDFDocumentProxy,
  page: number,
  onPage: (page: number) => void,
  scope?: Pick<ReaderProps, 'paperId' | 'annotations'>,
) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [start, setStart] = useState(page)
  const [raw, setRaw] = useState<FindHit[]>([])
  const [scanned, setScanned] = useState(0)
  const [cursor, select] = useState<FindCursor>()
  const [inspectContinuation, setInspectContinuation] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [failed, setFailed] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const current = useLatest(page)
  const go = useLatest(onPage)
  const annotations = scope?.annotations
  const paperId = scope?.paperId
  const pages = pdf.numPages
  const remarks = useMemo(
    () => findAnnotations(annotations, paperId, pages, query, MAX_MATCHES),
    [annotations, paperId, pages, query],
  )
  const hits = useMemo(
    () => orderedHits(raw, remarks, start, pages, scanned),
    [raw, remarks, start, pages, scanned],
  )
  const index = hitIndex(hits, cursor)
  const hit = hits[index]
  const key = hit && hitKey(hit)
  const destination = hit?.page

  // Navigation is tied to the selected result, not the active page. Manual page
  // turns and inspecting the other half of a cross-page result stay in place.
  useEffect(() => {
    if (destination && destination !== current.current) go.current(destination)
  }, [destination, key, go, current])

  useEffect(() => {
    if (!open || !query.trim()) return
    let stopped = false
    const matches: FindHit[] = []
    function add(hit?: FindHit) {
      if (!hit || matches.length >= MAX_MATCHES) return
      matches.push(hit)
    }
    async function scan() {
      let first: ReturnType<typeof searchablePage> | undefined
      let previous: ReturnType<typeof searchablePage> | undefined
      for (let i = 0; i < pdf.numPages && matches.length < MAX_MATCHES; i++) {
        const n = ((start - 1 + i) % pdf.numPages) + 1
        let text = ''
        try {
          text = await getText(pdf, n)
        } catch {
          if (stopped) return
          setFailed((count) => count + 1)
        }
        if (stopped) return
        const current = searchablePage(text, n)
        const hadText = matches.length > 0
        if (i === 0) first = current
        if (previous) add(boundaryHit(previous, current, query))
        for (const span of findInPage(current, query, MAX_MATCHES - matches.length)) add({ page: n, ...span })
        previous = current
        // Publish earlier remarks with the first text hit so navigation doesn't
        // jump forward to a later page and back again on the next batch.
        if (!hadText && matches.length) {
          setRaw([...matches])
          setScanned(i + 1)
        } else if (i === 0) setScanned(1)
        // Cached long documents must still yield for keyboard input and cancellation.
        if (i % 20 === 19) {
          setRaw([...matches])
          setScanned(i + 1)
          await new Promise((resolve) => setTimeout(resolve, 0))
          if (stopped) return
        }
      }
      if (!stopped) {
        if (previous && first) add(boundaryHit(previous, first, query))
        setRaw(matches)
        setScanned(pdf.numPages)
        setScanning(false)
      }
    }
    const timer = setTimeout(() => void scan(), 180)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [pdf, open, query, start])

  function change(value: string) {
    if (value === query) return
    setQuery(value)
    setFailed(0)
    setStart(page)
    select(undefined)
    setInspectContinuation(false)
    setRaw([])
    setScanned(0)
    setScanning(!!value.trim())
  }

  function step(delta: number) {
    if (!hits.length) return
    const next = (index + delta + hits.length) % hits.length
    select({ key: hitKey(hits[next]), index: next })
    setInspectContinuation(false)
    if (index === next && hits[next].page !== page) onPage(hits[next].page)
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
      : index +
        1 +
        ' / ' +
        hits.length +
        (scanning || raw.length === MAX_MATCHES || remarks.length === MAX_MATCHES ? '+' : '')
  const remark = hit && 'annotation' in hit ? hit : undefined
  const text = hit && 'start' in hit ? hit : undefined
  const second = text?.continuation
  const match = second?.page === page ? second : text
  const partner = second ? (match === text ? second : text) : undefined
  // Scrolling across a two-page result changes the active excerpt. Only an
  // explicit request to view the other half should reposition the document.
  function showPartner() {
    if (!partner) return
    setInspectContinuation(partner === second)
    onPage(partner.page)
  }
  const focusMatch = !partner || match === (inspectContinuation ? second : text)
  return {
    open,
    input,
    query,
    status,
    failed,
    match,
    partner,
    remark,
    change,
    show,
    close,
    step,
    showPartner,
    focusMatch,
  }
}

export type FindState = ReturnType<typeof usePdfFind>
