import { useEffect, useLayoutEffect, useState } from 'react'
import { clamp, locateSource, sourceAt } from './shared'
import type { Match, ReaderProps, Rect, Span, TextMap } from './shared'
import type { Source } from '../../shared/model'
import { marksForRange, selectedOffsets } from './selection'

type Popup = { source: Source; x: number; y: number; map: TextMap }

export function useTextSelection(paperId: string, page: number, map?: TextMap) {
  const [selection, setSelection] = useState<Popup | null>(null)
  useEffect(() => {
    if (!map) return
    let selecting = false
    function capture() {
      if (selecting || !map) return
      const selected = window.getSelection()
      const range = selected?.rangeCount ? selected.getRangeAt(0) : null
      const span = range && selectedOffsets(map, range)
      const source = span && sourceAt(paperId, page, map.text, span)
      if (!range || !source) {
        setSelection(null)
        return
      }
      const r = range.getBoundingClientRect()
      setSelection({
        map,
        source,
        x: clamp(r.left + r.width / 2, 124, innerWidth - 124),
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
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      document.removeEventListener('selectionchange', capture)
      document.removeEventListener('scroll', clear, true)
    }
  }, [map, page, paperId])
  return {
    popup: selection?.map === map ? selection : null,
    clearSelection: () => {
      const selected = window.getSelection()
      if (selected && map?.layer.contains(selected.anchorNode)) selected.removeAllRanges()
      setSelection(null)
    },
  }
}

export function useReaderMark(
  pane: React.RefObject<HTMLDivElement | null>,
  map: TextMap | undefined,
  { paperId, page, focus }: Pick<ReaderProps, 'paperId' | 'page' | 'focus'>,
  match?: Match,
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
  const enabled = query !== undefined || !!quote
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
    const rects = hit.span ? marksForRange(map.runs, hit.span, bounds) : []
    if (rects.length > 0) {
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
  }, [map, enabled, pane, paperId, page, quote, start, end, query, queryEnd])
  return enabled && result?.map === map ? result : null
}
