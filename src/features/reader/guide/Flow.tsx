import { useId, useLayoutEffect, useMemo, useRef } from 'react'
import type { Guide, GuideNode, GuideStep } from './guide'
import { Formula, Prose } from './Formula'

const width = 148,
  height = 62,
  gap = 62
type Position = { x: number; y: number }
export function flowLayout(guide: Guide) {
  const columns = new Map<number, GuideNode[]>()
  for (const n of guide.nodes) {
    const list = columns.get(n.stage) ?? []
    list.push(n)
    columns.set(n.stage, list)
  }
  const stages = [...columns.keys()].sort((a, b) => a - b)
  const positions = new Map<string, Position>()
  const pitch = height + 24
  const body = Math.max(...Array.from(columns.values(), (c) => c.length)) * pitch
  const outer = guide.edges.filter((e) => {
    const from = guide.nodes.find((n) => n.id === e.source)!
    const to = guide.nodes.find((n) => n.id === e.target)!
    return stages.indexOf(to.stage) - stages.indexOf(from.stage) !== 1
  })
  const margin = outer.length ? Math.min(outer.length, 10) * 10 + 16 : 0
  stages.forEach((s, i) => {
    const column = columns.get(s)!
    column
      .sort((a, b) => a.lane - b.lane)
      .forEach((n, row) => {
        positions.set(n.id, {
          x: gap / 2 + i * (width + gap),
          y: margin + (body - column.length * pitch) / 2 + row * pitch + 12,
        })
      })
  })
  const lines = guide.edges.map((edge) => {
    const from = positions.get(edge.source)!,
      to = positions.get(edge.target)!
    const x = from.x + width,
      y = from.y + height / 2,
      end = to.x - 5,
      target = to.y + height / 2
    const route = outer.indexOf(edge)
    const path =
      route === -1
        ? `M${x} ${y} C${x + gap * 0.6} ${y} ${end - gap * 0.6} ${target} ${end} ${target}`
        : `M${x} ${y} h14 V${8 + (route % 10) * 10} H${end - 10} V${target} H${end}`
    return { edge, path }
  })
  return { positions, lines, w: stages.length * (width + gap), h: body + margin }
}

export function Flow({
  guide,
  node,
  step,
  focus,
}: {
  guide: Guide
  node: GuideNode
  step?: GuideStep
  focus: (id: string) => void
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const view = useRef<HTMLDivElement>(null)
  const { positions, lines, w, h } = useMemo(() => flowLayout(guide), [guide])
  useLayoutEffect(() => {
    const el = view.current!
    const button = el.querySelector<HTMLElement>('[aria-pressed="true"]')!
    const reveal = () => {
      const r = button.getBoundingClientRect(),
        box = el.getBoundingClientRect()
      if (r.left < box.left + 8 || r.right > box.right - 8)
        el.scrollLeft += r.left - box.left + (r.width - box.width) / 2
      if (r.top < box.top + 6 || r.bottom > box.bottom - 6)
        el.scrollTop += r.top - box.top + (r.height - box.height) / 2
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(el)
    reveal()
    return () => observer.disconnect()
  }, [positions, node.id])
  return (
    <div className="fg-flow" aria-label="模块数据流" ref={view}>
      <div style={{ width: w, height: h }}>
        <svg width={w} height={h} aria-hidden>
          <defs>
            {['accent', 'graph'].map((color) => (
              <marker
                key={color}
                id={id + color}
                markerWidth="7"
                markerHeight="7"
                refX="5"
                refY="3"
                orient="auto"
              >
                <path d="M0 0 6 3 0 6Z" fill={'var(--' + color + ')'} />
              </marker>
            ))}
          </defs>
          {lines.map(({ edge, path }) => {
            const active = step ? step.active_edges.includes(edge.id) : edge.target === node.id
            const color = active ? 'accent' : 'graph'
            return (
              <path
                key={edge.id}
                d={path}
                fill="none"
                stroke={'var(--' + color + ')'}
                strokeWidth={active ? 1.8 : 1.2}
                strokeDasharray={edge.type === 'main' ? undefined : '5 3'}
                markerEnd={'url(#' + id + color + ')'}
              />
            )
          })}
        </svg>
        {guide.nodes.map((n) => {
          const p = positions.get(n.id)!
          const shape = n.io.outputs[0]?.shape
          return (
            <button
              key={n.id}
              aria-label={'定位模块 · ' + n.name}
              aria-pressed={node.id === n.id}
              data-active={step?.active_nodes.includes(n.id)}
              onClick={() => focus(n.id)}
              style={{ left: p.x, top: p.y, width, height }}
            >
              <strong className="cut">
                <Prose text={n.short_name || n.name} />
                {n.repeat_badge}
              </strong>
              {shape && (
                <span className="cut">
                  <Formula tex={shape} />
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
