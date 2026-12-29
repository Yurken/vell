import { useLayoutEffect, useRef } from 'react'
import type { TextMap } from './shared'
import { areaRect, type Area } from './annotations'
// A crop is just a view of the current canvas. Only the normalized area and
// any user-written note enter the workspace, never an encoded image.
export function AreaPreview({ area, map }: { area: Area; map: TextMap }) {
  const target = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const page = map.layer.parentElement?.querySelector('canvas')
    const canvas = target.current
    if (!page || !canvas) return
    const rect = areaRect(area, page.width, page.height)
    if (!rect) return
    const scale = Math.min(1, 950 / rect.width, 500 / rect.height)
    canvas.width = Math.max(1, Math.round(rect.width * scale))
    canvas.height = Math.max(1, Math.round(rect.height * scale))
    canvas
      .getContext('2d')
      ?.drawImage(page, rect.left, rect.top, rect.width, rect.height, 0, 0, canvas.width, canvas.height)
  }, [area, map])
  return <canvas className="rd-crop" ref={target} aria-label="框选预览" />
}
