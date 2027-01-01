import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clamp, locateSource } from './shared'
import type { Match, ReaderProps, Rect, Span, TextMap } from './shared'
import type { Source } from '../../shared/model'
import { marksForRange } from './selection'
import { registerSelection } from './selectionBridge'
import { selectionSources } from './spread'
import { readingLine } from './pageRows'
import { useLatest } from '../../shared/useLatest'
import { areaRect } from './annotations'

type Popup = { source: Source; sources: Source[]; x: number; y: number; layers: Element[] }

export function useTextSelection(
  paperId: string,
  maps: Map<number, TextMap>,
  activate?: (n: number) => void,
) {
  const [selection, setSelection] = useState<Popup | null>(null)
  const onActive = useLatest(activate)
  const current = useLatest(maps)
  useEffect(() => {
    const layers = [...maps.values()].map((map) => map.layer)
    return registerSelection(layers, (range) => selectionSources(paperId, maps, range))
  }, [paperId, maps])
  useEffect(() => {
    let selecting = false
    function capture() {
      if (selecting) return
      const selected = window.getSelection()
      const range = selected?.rangeCount ? selected.getRangeAt(0) : null
      const sources = range ? selectionSources(paperId, current.current, range) : []
      const source = sources[0]
      if (!range || !source) {
        setSelection(null)
        return
      }
      const r = range.getBoundingClientRect()
      if (sources.length === 1) onActive.current?.(source.page)
      setSelection({
        layers: sources.map((item) => current.current.get(item.page)!.layer),
        sources,
        source,
        x: innerWidth < 520 ? innerWidth / 2 : clamp(r.left + r.width / 2, 260, innerWidth - 260),
        y: r.top > 53 ? r.top - 47 : Math.min(r.bottom + 7, innerHeight - 47),
      })
    }
    function clear() {
      setSelection(null)
    }
    const down = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.rd-toolbar,.rd-controls,.rd-popup')) return
      selecting = true
      clear()
    }
    const up = () => {
      if (!selecting) return
      selecting = false
      capture()
    }
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    document.addEventListener('selectionchange', capture)
    document.addEventListener('scroll', clear, true)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      document.removeEventListener('selectionchange', capture)
      document.removeEventListener('scroll', clear, true)
    }
  }, [current, paperId, onActive])
  return {
    popup: selection?.layers.every((layer) => layer.isConnected) ? selection : null,
    clearSelection: () => {
      const selected = window.getSelection()
      const active = selected && !selected.isCollapsed && [...maps.values()].some((map) => map.layer.contains(selected.anchorNode))
      if (active) selected.removeAllRanges()
      setSelection(null)
      return !!active || !!selection
    },
  }
}

export function useReaderMark(
  pane: React.RefObject<HTMLDivElement | null>,
  map: TextMap | undefined,
  { paperId, page, focus }: Pick<ReaderProps, 'paperId' | 'page' | 'focus'>,
  match?: Match,
  scrollTo = true,
  relocation?: Source,
) {
  const [result, setResult] = useState<{
    rects: Rect[]
    map: TextMap
    error?: string
    span?: Span
  } | null>(null)
  const located = useRef<{ key: string; relocation?: Source } | null>(null)
  const at = match?.page === page ? match : undefined
  const source = focus?.paperId === paperId && focus.page === page ? focus : undefined
  const query = at?.start
  const queryEnd = at?.end
  const start = source?.start
  const end = source?.end
  const quote = source?.quote
  const { x, y, w, h } = source?.rect ?? {}
  const enabled = query !== undefined || !!quote || x !== undefined
  useLayoutEffect(() => {
    if (!enabled) {
      located.current = null
      return
    }
    if (!map) return
    const hit =
      query !== undefined && queryEnd !== undefined
        ? { span: { start: query, end: queryEnd } }
        : locateSource(map.text, { paperId, page, start, end, quote: quote ?? '' })
    const scroller = pane.current
    const sheet = map.layer.parentElement
    if (!scroller || !sheet) return
    const bounds = sheet.getBoundingClientRect()
    // A transient CSS scale also scales the marks. Measure new text only
    // when the replacement PDF.js layer is at its own coordinate scale.
    if (Math.abs(bounds.width - parseFloat(sheet.style.width)) > 0.1) return
    const area =
      query === undefined && x !== undefined && y !== undefined && w !== undefined && h !== undefined
        ? areaRect({ x, y, w, h }, bounds.width, bounds.height)
        : undefined
    const words = hit.span ? marksForRange(map.runs, hit.span, bounds) : []
    const rects = area ? [area, ...(start !== undefined && end !== undefined ? words : [])] : words
    // Repainting at the end of a zoom must not pull the viewport back to
    // an old search result or annotation.
    const key = JSON.stringify([paperId, page, query, queryEnd, start, end, quote, x, y, w, h])
    if (
      scrollTo &&
      rects.length > 0 &&
      (located.current?.key !== key || located.current.relocation !== relocation)
    ) {
      located.current = { key, relocation }
      const view = scroller.getBoundingClientRect()
      const target = rects[0]
      const space = scroller.clientHeight - bounds.height
      const margin = Math.min(24, space / 2)
      const offset = target.top - readingLine(scroller.clientHeight)
      // Keep both halves of a short spread visible for cross-page results.
      scroller.scrollTop +=
        bounds.top - view.top + (space > 0 ? clamp(offset, margin - space, -margin) : offset)
      scroller.scrollLeft += bounds.left - view.left + target.left + target.width / 2 - view.width / 2
    }
    setResult({
      ...hit,
      map,
      rects,
      error: hit.error ?? (rects.length === 0 ? '已到原页，无法显示文字位置。' : undefined),
    })
  }, [
    map,
    enabled,
    pane,
    paperId,
    page,
    quote,
    start,
    end,
    query,
    queryEnd,
    x,
    y,
    w,
    h,
    scrollTo,
    relocation,
  ])
  return enabled && result?.map === map ? result : null
}
