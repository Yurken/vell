import { useState } from 'react'
import type { Diagram } from './diagram'
import { diagramTemplate, templates, type Template } from './templates'
import { DiagramSvg } from './DiagramSvg'

export function Gallery({ create }: { create: (item: Diagram) => void }) {
  const [items] = useState(() => (Object.keys(templates) as Template[]).map(diagramTemplate))
  return (
    <div className="plot-gallery">
      {items.map((item) => (
        <button key={item.id} aria-label={item.name} onClick={() => create(item)}>
          <DiagramSvg diagram={item} />
          <span>{item.name}</span>
        </button>
      ))}
    </div>
  )
}
