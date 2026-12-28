import { useEffect, useLayoutEffect, useState } from 'react'
import { clamp, locateSource } from './shared'
import type { Match, ReaderProps, Rect, Span, TextMap } from './shared'
import type { Source } from '../../shared/model'
import { marksForRange } from './selection'
import { registerSelection } from './selectionBridge'
import { selectionSources } from './spread'
import { useLatest } from '../../shared/useLatest'
import { areaRect } from './annotations'

type Popup = { source: Source; sources: Source[]; x: number; y: number; map: TextMap; right?: TextMap }

export function useTextSelection(
  paperId: string,
  page: number,
  activate: (n: number) => void,
  map?: TextMap,
  right?: TextMap,
) {
  const [selection, setSelection] = useState<Popup | null>(null)
  const onActive = useLatest(activate)
  useEffect(() => {
    if (!map) return
    const release = registerSelection(map.layer, right?.layer, (range) =>
      selectionSources(paperId, page, map, range, right),
    )
    let selecting = false
    function capture() {
      if (selecting || !map) return
      const selected = window.getSelection()
      const range = selected?.rangeCount ? selected.getRangeAt(0) : null
      const sources = range ? selectionSources(paperId, page, map, range, right) : []
      const source = sources[0]
      if (!range || !source) {
        setSelection(null)
        return
      }
      const r = range.getBoundingClientRect()
      if (sources.length === 1) onActive.current(source.page)
      setSelection({
        map,
        right,
        sources,
        source,
        x: innerWidth < 460 ? innerWidth / 2 : clamp(r.left + r.width / 2, 230, innerWidth - 230),
        y: r.top > 53 ? r.top - 47 : Math.min(r.bottom + 7, innerHeight - 47),
      })
    }
    function clear() {
      setSelection(null)
    }
    const down = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('.rd-toolbar,.rd-popup')) return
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
      release()
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      document.removeEventListener('selectionchange', capture)
      document.removeEventListener('scroll', clear, true)
    }
  }, [map, page, paperId, right, onActive])
  return {
    popup: selection?.map === map && selection?.right === right ? selection : null,
    clearSelection: () => {
      const selected = window.getSelection()
      if (
        selected &&
        (map?.layer.contains(selected.anchorNode) || right?.layer.contains(selected.anchorNode))
      )
        selected.removeAllRanges()
      setSelection(null)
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
    if (!map || !enabled) return
    const hit =
      query !== undefined && queryEnd !== undefined
        ? { span: { start: query, end: queryEnd } }
        : locateSource(map.text, { paperId, page, start, end, quote: quote ?? '' })
    const scroller = pane.current
    const sheet = map.layer.parentElement
    if (!scroller || !sheet) return
    const bounds = sheet.getBoundingClientRect()
    const area =
      query === undefined && x !== undefined && y !== undefined && w !== undefined && h !== undefined
        ? areaRect({ x, y, w, h }, bounds.width, bounds.height)
        : undefined
    const words = hit.span ? marksForRange(map.runs, hit.span, bounds) : []
    const rects = area ? [area, ...(start !== undefined && end !== undefined ? words : [])] : words
    if (scrollTo && rects.length > 0) {
      const view = scroller.getBoundingClientRect()
      const target = rects[0]
      scroller.scrollTop += bounds.top - view.top + target.top - view.height * 0.36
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
