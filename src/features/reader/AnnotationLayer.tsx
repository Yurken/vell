import { useLayoutEffect, useState } from 'react'
import { MessageSquareText } from 'lucide-react'
import type { Source } from '../../shared/model'
import { mapSource, pageMarks } from './annotations'
import { DrawingSurface } from './DrawingSurface'
import type { PdfAnnotation, Rect, TextMap } from './shared'
import { colorOf, styleOf, type InkColor, type Shape } from './markup'

type Visible = { source: Source; id?: string; rects: Rect[] }

export function AnnotationLayer({
  map,
  paperId,
  page,
  annotations,
  excerpts = [],
  open,
  draw,
  color,
}: {
  map: TextMap
  paperId: string
  page: number
  annotations: PdfAnnotation[]
  excerpts?: Source[]
  open: (source: Source, exact?: PdfAnnotation) => void
  draw?: Shape
  color: InkColor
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
            <div
              key={id ?? index}
              className={id ? 'rd-annotation' : 'rd-excerpt'}
              data-shape={saved && styleOf(saved)}
              data-ink={saved && colorOf(saved)}
            >
              {rects.map((rect, i) => (
                <span key={i} style={rect} className={source.rect && !source.textRegion ? 'rd-area' : ''} />
              ))}
              {saved && (
                <button
                  type="button"
                  onClick={() => open(source, saved)}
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
      {draw && (
        <DrawingSurface
          draw={draw}
          color={color}
          onFrame={(rect) => open({ paperId, page, quote: '', rect })}
        />
      )}
    </>
  )
}
