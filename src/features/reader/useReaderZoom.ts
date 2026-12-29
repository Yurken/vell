import { useEffect, useRef, type RefObject } from 'react'
import { useLatest } from '../../shared/useLatest'
import { clamp } from './shared'

type Point = { x: number; y: number }

export function useReaderZoom(
  pane: RefObject<HTMLDivElement | null>,
  zoom: number,
  onZoom: (value: number) => void,
) {
  const latest = useLatest({ zoom, onZoom })
  const anchor = useRef<Point | null>(null)
  useEffect(() => {
    const host = pane.current
    if (!host) return
    let frame = 0
    let value = latest.current.zoom
    let gestureStart = 0
    let point: Point
    const change = (next: number, event: MouseEvent) => {
      value = clamp(next, 50, 300)
      const box = host.getBoundingClientRect()
      point = {
        x: event.clientX ? event.clientX - box.left : box.width / 2,
        y: event.clientY ? event.clientY - box.top : box.height / 2,
      }
      frame ||= requestAnimationFrame(() => {
        frame = 0
        const rounded = Math.round(value)
        if (rounded === latest.current.zoom) return
        anchor.current = point
        latest.current.onZoom(rounded)
      })
    }
    function wheel(event: WheelEvent) {
      // Chromium and Windows precision touchpads deliver pinch as Ctrl+wheel.
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      if (gestureStart || !event.deltaY) return
      if (!frame && Math.round(value) !== latest.current.zoom) value = latest.current.zoom
      const delta = event.deltaY
      const step =
        event.deltaMode || Math.abs(delta) >= 40
          ? Math.sign(delta) * 10
          : clamp(value * (1 - Math.exp(-delta / 100)), -10, 10)
      change(value - step, event)
    }
    // macOS WKWebView reports a cumulative magnification from gesturestart.
    function gesture(event: Event) {
      event.preventDefault()
      if (event.type === 'gesturestart') gestureStart = latest.current.zoom
      if (event.type === 'gestureend') gestureStart = 0
      const e = event as MouseEvent & { scale: number }
      if (gestureStart && e.scale > 0) change(gestureStart * e.scale, e)
    }
    const types = ['gesturestart', 'gesturechange', 'gestureend']
    host.addEventListener('wheel', wheel, { passive: false })
    for (const type of types) host.addEventListener(type, gesture, { passive: false })
    return () => {
      cancelAnimationFrame(frame)
      host.removeEventListener('wheel', wheel)
      for (const type of types) host.removeEventListener(type, gesture)
    }
  }, [pane, latest])
  return anchor
}
