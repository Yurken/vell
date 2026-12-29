import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { areaRect, frame, type Area, type Point } from '../annotations'
import { canvasFor } from '../ocr'
import type { GuideBox, GuideNode } from './guide'

export const whole = { x: 0, y: 0, w: 1, h: 1 }
export function useFigure(pdf: PDFDocumentProxy, page: number, rect?: Area) {
  const [result, set] = useState<{ page: number; rect: Area; src?: string; error?: string }>()
  useEffect(() => {
    if (!rect) return
    let current = true
    canvasFor({ pdf, source: { paperId: '', page, rect, quote: '' } })
      .then((canvas) => {
        try {
          if (!current) return
          const src = canvas.toDataURL('image/jpeg', 0.94)
          if (!src.startsWith('data:image/jpeg;') || src.length > 10500000) throw Error()
          set({ page, rect, src })
        } finally {
          canvas.width = canvas.height = 0
        }
      })
      .catch(() => {
        if (current) set({ page, rect, error: '无法读取图像，请重新框选。' })
      })
    return () => {
      current = false
    }
  }, [pdf, page, rect])
  return result && result.page === page && result.rect === rect ? result : undefined
}

function style(area: Area) {
  const r = areaRect(area, 100, 100)!
  return { left: r.left + '%', top: r.top + '%', width: r.width + '%', height: r.height + '%' }
}
export function areaOf([x, y, r, b]: GuideBox): Area {
  return { x: x / 1000, y: y / 1000, w: (r - x) / 1000, h: (b - y) / 1000 }
}
export function boxOf(area: Area): GuideBox {
  return [
    Math.round(area.x * 1000),
    Math.round(area.y * 1000),
    Math.round((area.x + area.w) * 1000),
    Math.round((area.y + area.h) * 1000),
  ]
}
function point(e: PointerEvent) {
  const r = e.currentTarget.getBoundingClientRect()
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
}
type Props = {
  src: string
  label: string
  crop?: Area
  change?: (area: Area) => void
  nodes?: GuideNode[]
  selected?: string
  focus?: (id: string) => void
}
export function Figure({ src, label, crop, change, nodes, selected, focus }: Props) {
  const anchor = useRef<{ id: number; at: Point } | undefined>(undefined)
  const [drag, setDrag] = useState<Area>()
  const rect = drag ?? crop
  return (
    <div
      className="fg-photo"
      data-marking={!!change}
      onPointerDown={(e) => {
        if (!change || !e.isPrimary || e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        anchor.current = { id: e.pointerId, at: point(e) }
      }}
      onPointerMove={(e) => {
        if (anchor.current?.id === e.pointerId) setDrag(frame(anchor.current.at, point(e)))
      }}
      onPointerUp={(e) => {
        if (anchor.current?.id !== e.pointerId) return
        const result = frame(anchor.current.at, point(e))
        anchor.current = undefined
        setDrag(undefined)
        if (result.w >= 0.008 && result.h >= 0.008) change?.(result)
      }}
      onLostPointerCapture={() => {
        anchor.current = undefined
        setDrag(undefined)
      }}
    >
      <img
        src={src}
        onLoad={(e) => {
          const img = e.currentTarget
          img.parentElement!.style.setProperty('--ratio', String(img.naturalWidth / img.naturalHeight))
        }}
        draggable={false}
        alt={label}
      />
      {rect && rect.w > 0 && rect.h > 0 && <span className="fg-crop" style={style(rect)} />}
      {!change &&
        nodes?.map(
          (n) =>
            n.bbox && (
              <button
                type="button"
                className="fg-pin"
                key={n.id}
                aria-label={'原图 · ' + n.name}
                aria-pressed={n.id === selected}
                onClick={() => focus?.(n.id)}
                style={style(areaOf(n.bbox))}
              />
            ),
        )}
    </div>
  )
}
