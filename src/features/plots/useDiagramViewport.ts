import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { clamp, type DiagramNode } from './diagram'
import { selectionBounds } from './diagramTransforms'

// Measure the sheet itself. Scroll extents may include asymmetric padding
// and engines round fractional scroll offsets differently.
function alignPaper(view: HTMLElement, paper: DOMRect, x: number, y: number) {
  const frame = view.getBoundingClientRect()
  view.scrollTo(
    Math.round(view.scrollLeft + paper.left + x * paper.width - frame.left - frame.width / 2),
    Math.round(view.scrollTop + paper.top + y * paper.height - frame.top - frame.height / 2),
  )
}

export function useDiagramViewport(sheetWidth: number, height: number) {
  const viewport = useRef<HTMLDivElement>(null)
  const overlay = useRef<SVGSVGElement>(null)
  const [zoom, setZoom] = useState(100)
  const current = useRef(100)
  const anchor = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const center = useCallback(() => {
    const view = viewport.current
    const paper = overlay.current?.getBoundingClientRect()
    if (view && paper) alignPaper(view, paper, 0.5, 0.5)
  }, [])
  const scale = useCallback((value: number, clientX?: number, clientY?: number) => {
    const sheet = overlay.current?.getBoundingClientRect()
    const frame = viewport.current?.getBoundingClientRect()
    if (!sheet || !frame) return
    const left = clientX ?? frame.left + frame.width / 2
    const top = clientY ?? frame.top + frame.height / 2
    const next = clamp(Math.round(value), 500, 25)
    if (next === current.current) return
    anchor.current = { x: (left - sheet.left) / sheet.width, y: (top - sheet.top) / sheet.height, left, top }
    current.current = next
    setZoom(next)
  }, [])
  const focus = useCallback(
    (nodes: DiagramNode[] = []) => {
      const view = viewport.current
      const sheet = overlay.current?.getBoundingClientRect()
      if (!view || !sheet) return
      const frame = view.getBoundingClientRect()
      const box = nodes.length ? selectionBounds(nodes) : { x: 0, y: 0, w: sheetWidth, h: height }
      const factor = Math.min((frame.width - 64) / box.w, (frame.height - 64) / box.h)
      const next = nodes.length ? clamp(Math.floor((factor * sheetWidth * zoom) / sheet.width), 500, 25) : 100
      const x = (box.x + box.w / 2) / sheetWidth,
        y = (box.y + box.h / 2) / height
      const left = frame.left + frame.width / 2,
        top = frame.top + frame.height / 2
      if (next === zoom) {
        view.scrollBy(sheet.left + x * sheet.width - left, sheet.top + y * sheet.height - top)
      } else {
        anchor.current = { x, y, left, top }
        current.current = next
        setZoom(next)
      }
    },
    [sheetWidth, height, zoom],
  )
  useLayoutEffect(() => {
    const point = anchor.current
    const sheet = overlay.current?.getBoundingClientRect()
    if (point && sheet) {
      viewport.current?.scrollBy(
        sheet.left + point.x * sheet.width - point.left,
        sheet.top + point.y * sheet.height - point.top,
      )
      anchor.current = null
    } else center()
  }, [zoom, sheetWidth, height, center])
  useLayoutEffect(() => {
    const view = viewport.current!
    // A wrapping inspector or a sidebar toggle must not lose the section
    // of the diagram the user is inspecting at high zoom.
    let position = { x: 0.5, y: 0.5 }
    let width = view.clientWidth
    let height = view.clientHeight
    let restoredLeft = view.scrollLeft
    let restoredTop = view.scrollTop
    function remember() {
      // Browsers can clamp a scroll offset before the resize observer runs.
      if (view.clientWidth !== width || view.clientHeight !== height) return
      // A scroll event from our own resize correction is not a new pan.
      // Reusing its rounded offset accumulates drift across narrow widths.
      if (view.scrollLeft === restoredLeft && view.scrollTop === restoredTop) return
      const paper = overlay.current?.getBoundingClientRect()
      const frame = view.getBoundingClientRect()
      if (!paper?.width || !paper.height) return
      restoredLeft = view.scrollLeft
      restoredTop = view.scrollTop
      position = {
        x: (frame.left + frame.width / 2 - paper.left) / paper.width,
        y: (frame.top + frame.height / 2 - paper.top) / paper.height,
      }
    }
    const observer = new ResizeObserver(() => {
      width = view.clientWidth
      height = view.clientHeight
      const paper = overlay.current?.getBoundingClientRect()
      if (!paper) return
      alignPaper(view, paper, position.x, position.y)
      restoredLeft = view.scrollLeft
      restoredTop = view.scrollTop
    })
    view.addEventListener('scroll', remember, { passive: true })
    observer.observe(view)
    function wheel(e: WheelEvent) {
      if ((!e.ctrlKey && !e.metaKey) || e.target instanceof HTMLTextAreaElement) return
      e.preventDefault()
      const pixels = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      scale(current.current * Math.exp(-clamp(pixels, 120, -120) * 0.003), e.clientX, e.clientY)
    }
    view.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      view.removeEventListener('scroll', remember)
      view.removeEventListener('wheel', wheel)
    }
  }, [center, scale])
  const width = `min(${zoom}cqw, ${(zoom * sheetWidth) / height}cqh)`
  const paperHeight = `min(${(zoom * height) / sheetWidth}cqw, ${zoom}cqh)`
  const plane = { width: `calc(150cqw + ${width})`, height: `calc(150cqh + ${paperHeight})` }
  return { viewport, overlay, zoom, scale, focus, width, plane }
}
