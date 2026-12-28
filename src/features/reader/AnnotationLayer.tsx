import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { MessageSquareText } from 'lucide-react'
import type { Source } from '../../shared/model'
import { frame, mapSource, pageMarks, type Area, type Point } from './annotations'
import type { PdfAnnotation, Rect, TextMap } from './shared'

function relative(event: PointerEvent<HTMLDivElement>): Point {
  const box = event.currentTarget.getBoundingClientRect()
  return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
}

function DrawingSurface({ onFrame }: { onFrame: (area: Area) => void }) {
  const start = useRef<Point | null>(null)
  const [box, setBox] = useState<Area>()
  function cancel() {
    start.current = null
    setBox(undefined)
  }
  return (
    <div
      className="rd-draw"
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

type Visible = { source: Source; id?: string; rects: Rect[] }

export function AnnotationLayer({
  map,
  paperId,
  page,
  annotations,
  excerpts = [],
  open,
  draw,
}: {
  map: TextMap
  paperId: string
  page: number
  annotations: PdfAnnotation[]
  excerpts?: Source[]
  open: (source: Source) => void
  draw: boolean
}) {
  const [marks, setMarks] = useState<Visible[]>([])
  // Workspace edits clone source objects. Avoid measuring all ranges on scroll.
  const serialized = JSON.stringify(pageMarks(paperId, page, annotations, excerpts))
  useLayoutEffect(() => {
    const entries = JSON.parse(serialized) as ReturnType<typeof pageMarks>
    const bounds = map.layer.parentElement?.getBoundingClientRect()
    if (!bounds) return
    setMarks(entries.map((entry) => ({ ...entry, rects: mapSource(map, entry.source, bounds) })))
  }, [map, serialized])
  return (
    <>
      <div className="rd-ink">
        {marks.map(({ source, id, rects }, index) => {
          const first = rects[0]
          if (!first) return null
          const saved = annotations.find((a) => a.id === id)
          return (
            <div key={id ?? index} className={id ? 'rd-annotation' : 'rd-excerpt'}>
              {rects.map((rect, i) => (
                <span key={i} style={rect} className={source.rect ? 'rd-area' : ''} />
              ))}
              {saved && (
                <button
                  type="button"
                  onClick={() => open(source)}
                  style={{ top: Math.max(0, first.top - 2) }}
                  aria-label={'编辑标注 · ' + (saved.note || source.quote || '框选区域').slice(0, 28)}
                  title={saved.note || source.quote || '框选区域'}
                >
                  {saved.note ? <MessageSquareText /> : <i />}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {draw && <DrawingSurface onFrame={(rect) => open({ paperId, page, quote: '', rect })} />}
    </>
  )
}
