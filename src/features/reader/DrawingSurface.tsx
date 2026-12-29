import { useRef, useState, type PointerEvent } from 'react'
import { frame, type Area, type Point } from './annotations'
import type { InkColor, Shape } from './markup'
import './markup.css'
function relative(event: PointerEvent<HTMLDivElement>): Point {
  const box = event.currentTarget.getBoundingClientRect()
  return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
}

export function DrawingSurface({
  onFrame,
  draw,
  color,
}: {
  onFrame: (area: Area) => void
  draw: Shape
  color: InkColor
}) {
  const start = useRef<Point | null>(null)
  const [box, setBox] = useState<Area>()
  function cancel() {
    start.current = null
    setBox(undefined)
  }
  return (
    <div
      className="rd-draw"
      data-shape={draw}
      data-ink={color}
      aria-label="框选区域"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = relative(e)
      }}
      onPointerMove={(e) => {
        if (e.isPrimary && start.current) setBox(frame(start.current, relative(e)))
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary || !start.current) return
        const area = frame(start.current, relative(e))
        cancel()
        if (area.w * e.currentTarget.clientWidth >= 6 && area.h * e.currentTarget.clientHeight >= 6)
          onFrame(area)
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      {box && (
        <span
          style={{
            left: box.x * 100 + '%',
            top: box.y * 100 + '%',
            width: box.w * 100 + '%',
            height: box.h * 100 + '%',
          }}
        />
      )}
    </div>
  )
}
