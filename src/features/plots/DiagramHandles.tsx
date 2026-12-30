import { handles, selectionBounds } from './diagramTransforms'
import type { DiagramNode } from './diagram'

export function DiagramHandles({ nodes, scale }: { nodes: DiagramNode[]; scale: number }) {
  if (!nodes.length) return null
  const { x, y, w, h } = selectionBounds(nodes)
  const single = nodes.length === 1
  const size = 9 * scale
  const port = Math.min(5 * scale, w / 4, h / 4)
  const pad = 4 * scale
  return (
    <g className="diagram-handles" fill="white" stroke="#2770aa" strokeWidth={1.5 * scale}>
      {!single &&
        nodes.map((n) => (
          <rect
            key={n.id}
            x={n.x}
            y={n.y}
            width={n.w}
            height={n.h}
            fill="none"
            opacity={0.5}
            pointerEvents="none"
          />
        ))}
      <rect
        x={x - pad}
        y={y - pad}
        width={w + 2 * pad}
        height={h + 2 * pad}
        fill="none"
        pointerEvents="none"
      />
      {handles.map((handle) => {
        const corner = handle.length === 2
        if (!corner && (handle === 'n' || handle === 's' ? w : h) < 42 * scale) return null
        const gap = single && !corner ? 15 * scale : pad
        const cx = handle.includes('w') ? x - gap : handle.includes('e') ? x + w + gap : x + w / 2
        const cy = handle.includes('n') ? y - gap : handle.includes('s') ? y + h + gap : y + h / 2
        return (
          <rect
            key={handle}
            data-resize={handle}
            x={cx - size / 2}
            y={cy - size / 2}
            width={size}
            height={size}
            rx={1.5 * scale}
            style={{ cursor: handle + '-resize' }}
          />
        )
      })}
      {single &&
        Object.entries({
          left: [x, y + h / 2],
          right: [x + w, y + h / 2],
          top: [x + w / 2, y],
          bottom: [x + w / 2, y + h],
        }).map(([side, [cx, cy]]) => <circle key={side} cx={cx} cy={cy} r={port} data-port={side} />)}
    </g>
  )
}
