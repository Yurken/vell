import { useState, useRef } from 'react'
import type { Source } from '../../shared/model'
import { areaRect, type Area } from '../reader/annotations'
import { usePreviewPosition } from './usePreviewPosition'
import { Figure } from '../writing/Figure'
import type { Hit } from '../workspace/find'

export function RegionIcon({ area }: { area: Area }) {
  const box = areaRect(area, 14, 18)
  return (
    <svg aria-hidden="true" width="18" height="22" viewBox="0 0 18 22" fill="none">
      <rect x="1.5" y="1.5" width="15" height="19" rx="2" stroke="currentColor" />
      {box && (
        <rect
          x={2 + box.left}
          y={2 + box.top}
          width={box.width}
          height={box.height}
          fill="var(--accent)"
          fillOpacity="0.25"
          stroke="var(--accent)"
        />
      )}
    </svg>
  )
}

export function AnnotationLabel({ category, match }: { category: string; match?: string }) {
  const split = category.lastIndexOf(' · 第 ')
  const part = split === -1 ? category : category.slice(0, split)
  return (
    <span className="muted search-mark-label" title={category}>
      <span className="cut">
        {match ? match + ' · ' : ''}
        {part}
      </span>
      {split >= 0 && <span>{category.slice(split)}</span>}
    </span>
  )
}

type Props = { source: Source; text: string; field: Hit['annotationField'] }

// The preview is strictly local. Preview state never changes the selected material or the figure option.
export function AnnotationPreview({ source, text, field }: Props) {
  const [open, show] = useState(false)
  const origin = useRef<HTMLDivElement>(null)
  usePreviewPosition(origin, open)
  const area = source.rect && areaRect(source.rect, 1, 1)
  const quote = field === 'note' && source.quote.trim() && source.quote.trim() !== text.trim()
  return (
    <>
      <p>{text}</p>
      {(area || quote) && (
        <div className="search-origin" ref={origin}>
          <button type="button" className="link" aria-expanded={open} onClick={() => show(!open)}>
            {area ? (open ? '收起原图' : '核对原图') : open ? '收起原句' : '核对原句'}
          </button>
          {open && area && <Figure source={source} />}
          {open && quote && <blockquote className="quote">{source.quote}</blockquote>}
        </div>
      )}
    </>
  )
}
