import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { useLatest } from '../../shared/useLatest'
import { pageLayout } from './spread'
import {
  pageRows,
  readingLine,
  readingPosition,
  rowAt,
  scalePoint,
  scrollTarget,
  type Book,
} from './pageRows'
import { pageWidth, usePageWidth, type RenderedPage } from './usePdfPage'
import { useReaderZoom } from './useReaderZoom'
import type { ReaderProps, TextMap } from './shared'

type ViewProps = Pick<ReaderProps, 'page' | 'zoom' | 'spread' | 'scroll' | 'onScrollChange' | 'onZoom'>
type View = { book: Book; top: number; left: number; x: number; y: number; height: number; restore?: number }

export function useSpread(pdf: PDFDocumentProxy, props: ViewProps) {
  const { page, zoom, spread } = props
  const { ref: pane, width, height } = usePageWidth()
  const layout = pageLayout(page, pdf.numPages, width, spread)
  const [ratios, setRatios] = useState(new Map<number, number>())
  const measure = useCallback((n: number, ratio: number) => {
    setRatios((old) => {
      const estimate = old.get(n) ?? old.values().next().value
      return estimate === ratio ? old : new Map(old).set(n, ratio)
    })
  }, [])
  const sheetWidth = pageWidth(layout.width, zoom)
  const book = useMemo(
    () => pageRows(pdf.numPages, sheetWidth, layout.paired, ratios),
    [pdf, sheetWidth, layout.paired, ratios],
  )
  const viewport = useBookScroll(pane, book, height, props)
  const [rendered, setRendered] = useState(new Map<number, RenderedPage | null>())
  const register = useCallback((n: number, result: RenderedPage | null) => {
    setRendered((old) => new Map(old).set(n, result))
    return () =>
      setRendered((old) => {
        const next = new Map(old)
        next.delete(n)
        return next
      })
  }, [])
  const maps = useMemo(() => {
    const layers = new Map<number, TextMap>()
    for (const [n, result] of rendered) if (result) layers.set(n, result.map)
    return layers
  }, [rendered])
  const current = rendered.get(page)

  return { ...viewport, pdf, pane, book, layout, page, zoom, current, maps, measure, register }
}

function useBookScroll(
  pane: React.RefObject<HTMLDivElement | null>,
  book: Book,
  height: number,
  { page, zoom, onZoom, scroll = 0, onScrollChange }: ViewProps,
) {
  const content = useRef<HTMLDivElement>(null)
  const anchor = useReaderZoom(pane, zoom, onZoom)
  const initial = useLatest(scroll)
  const publish = useLatest(onScrollChange)
  const view = useRef<View | null>(null)
  const active = useRef(page)
  const [range, setRange] = useState({ start: 0, end: 0 })

  // A page change from a click, a selection or scrolling must never cause a
  // jump. Only explicit navigation (outline, page field, citation…) moves us.
  const activate = useCallback(
    (n: number) => {
      const host = pane.current
      const pos = view.current
      if (!host || !pos || n === active.current) return
      active.current = n
      pos.restore = undefined
      const progress = readingPosition(pos.book, host.scrollTop - pos.top, host.clientHeight, n)
      publish.current(n, progress.page === n ? progress.fraction : 0)
    },
    [pane, publish],
  )

  useLayoutEffect(() => {
    const host = pane.current
    const pages = content.current
    if (!host || !pages || !book.sheetWidth || !height) return
    const prev = view.current
    const top = pages.offsetTop
    const left = pages.offsetLeft
    const row = book.rowFor(page)
    const jump = active.current !== page
    const jumpRow = !row.pages.includes(active.current)
    active.current = page
    const switching = !prev || prev.book.columns !== book.columns
    // Preserve an explicit destination while placeholder heights are being
    // replaced by the real dimensions of this page and its neighbours.
    const restore =
      switching || jumpRow
        ? initial.current
        : prev.book.sheetWidth === book.sheetWidth
          ? prev.restore
          : undefined
    if (restore !== undefined) {
      host.scrollTop = scrollTarget(book, page, restore, top, host.clientHeight)
    } else if (prev && (prev.book !== book || height !== prev.height)) {
      // A task can change the width or the height of the reader. Keep the
      // previous reading line in view and don't scroll a clamped first page
      // down when the task closes and the page grows back to full width.
      const previousHeight = prev.height + host.clientHeight - height
      const point = anchor.current ?? { x: host.clientWidth / 2, y: readingLine(previousHeight) }
      const fixed = scalePoint(prev.book, book, prev.x + point.x - prev.left, prev.y + point.y - prev.top)
      const line = anchor.current?.y ?? readingLine(host.clientHeight)
      host.scrollTop = !anchor.current && prev.y === 0 ? 0 : top + fixed.y - line
      host.scrollLeft = left + fixed.x - point.x
    }
    const zoomed = !!anchor.current
    anchor.current = null
    if (book.columns === 2 && (jump || switching)) {
      const x = left + (page - row.first) * (book.width - book.sheetWidth)
      if (x >= host.scrollLeft + host.clientWidth || x + book.sheetWidth <= host.scrollLeft)
        host.scrollLeft = x - left
    }

    const pos = { book, top, left, x: host.scrollLeft, y: host.scrollTop, height, restore }
    view.current = pos
    const updateRange = () => {
      // One extra row on either side keeps ordinary wheel scrolling ready
      // without keeping a full-resolution canvas for every page in memory.
      const start = Math.max(0, rowAt(book.rows, pos.y - top) - 1)
      const end = rowAt(book.rows, pos.y - top + host.clientHeight) + 2
      setRange((old) => (old.start === start && old.end === end ? old : { start, end }))
    }
    updateRange()
    const remember = () => {
      const progress = readingPosition(book, pos.y - top, host.clientHeight, active.current)
      const edge =
        pos.y <= 0
          ? book.rows[0]
          : pos.y >= host.scrollHeight - host.clientHeight - 1
            ? book.rows.at(-1)
            : undefined
      if (edge && !edge.pages.includes(progress.page)) {
        progress.page = edge.pages.includes(active.current) ? active.current : edge.first
        progress.fraction = 0
      }
      active.current = progress.page
      publish.current(progress.page, progress.fraction)
    }
    if (zoomed) remember()
    let frame = 0
    const update = () => {
      frame = 0
      pos.x = host.scrollLeft
      if (pos.y === host.scrollTop) return
      pos.restore = undefined
      pos.y = host.scrollTop
      updateRange()
      remember()
    }
    const schedule = () => {
      frame ||= requestAnimationFrame(update)
    }
    host.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      host.removeEventListener('scroll', schedule)
    }
  }, [pane, book, height, page, initial, publish, anchor])
  return { content, rows: book.rows.slice(range.start, range.end), activate }
}
