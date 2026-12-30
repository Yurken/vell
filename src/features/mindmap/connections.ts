import type { Topic } from 'mind-elixir'
import { branchPaths } from './branches'
import { sketchLine } from './sketch'
import type { LineOptions, NodeDetails, SheetOptions } from './options'
import type { Preset } from './styles'
import type { Canvas } from './tree'

const ns = 'http://www.w3.org/2000/svg'
type Box = { x: number; y: number; w: number; h: number }
function bounds(topic: HTMLElement, canvas: HTMLElement): Box {
  let x = 0,
    y = 0
  for (let el: HTMLElement | null = topic; el && el !== canvas; el = el.offsetParent as HTMLElement | null) {
    x += el.offsetLeft
    y += el.offsetTop
  }
  return { x, y, w: topic.offsetWidth, h: topic.offsetHeight }
}
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) {
  const el = document.createElementNS(ns, tag)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
  return el
}

function edge(
  layer: DocumentFragment | SVGGElement,
  d: string,
  options: LineOptions,
  ink: string,
  width: number,
  x: number,
  y: number,
  angle: number,
) {
  const path = svg('path', {
    d,
    stroke: ink,
    'stroke-width': width,
    fill: 'none',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  })
  if (options.dash === 'dashed') path.setAttribute('stroke-dasharray', `${3 * width + 2} ${2 * width + 2}`)
  if (options.dash === 'dotted') path.setAttribute('stroke-dasharray', '0.1 ' + (width * 2 + 3))
  layer.append(path)
  if (!options.end || options.end === 'plain') return
  const transform = `translate(${x} ${y}) rotate(${angle}) scale(${0.75 + width * 0.12})`
  if (options.end === 'dot') layer.append(svg('circle', { transform, cx: -3, cy: 0, r: 3.5, fill: ink }))
  else
    layer.append(
      svg('path', {
        transform,
        fill: ink,
        d: options.end === 'arrow' ? 'M0 0 L-10 -4.5 L-8 0 L-10 4.5Z' : 'M0 0 L-5 -4 L-10 0 L-5 4Z',
      }),
    )
}

function tie(
  layer: DocumentFragment | SVGGElement,
  a: Box,
  b: Box,
  label: string,
  ink: string,
  text: string,
  bg: string,
) {
  const dx = b.x + b.w / 2 - a.x - a.w / 2,
    dy = b.y + b.h / 2 - a.y - a.h / 2
  const horizontal = Math.abs(dx) > Math.abs(dy)
  const x1 = a.x + a.w / 2 + (horizontal ? (Math.sign(dx) * a.w) / 2 : 0),
    y1 = a.y + a.h / 2 + (horizontal ? 0 : (Math.sign(dy) * a.h) / 2)
  const x2 = b.x + b.w / 2 - (horizontal ? (Math.sign(dx) * b.w) / 2 : 0),
    y2 = b.y + b.h / 2 - (horizontal ? 0 : (Math.sign(dy) * b.h) / 2)
  const cx = (x1 + x2) / 2 + (horizontal ? 0 : 34),
    cy = (y1 + y2) / 2 - (horizontal ? 34 : 0)
  edge(
    layer,
    `M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`,
    { dash: 'dashed', end: 'arrow' },
    ink,
    1.6,
    x2,
    y2,
    (Math.atan2(y2 - cy, x2 - cx) * 180) / Math.PI,
  )
  if (!label) return
  const caption = svg('text', {
    x: (x1 + 2 * cx + x2) / 4,
    y: (y1 + 2 * cy + y2) / 4,
    'font-size': 12,
    'text-anchor': 'middle',
    fill: text,
    stroke: bg,
    'stroke-width': 4,
    'paint-order': 'stroke',
  })
  caption.textContent = label
  layer.append(caption)
}

// The library batches consecutive child edges in one path. Draw each separately
// only when an individual stroke, endpoint or free-positioned topic requires it.
export function drawConnections(
  mind: Canvas,
  sheet: SheetOptions,
  preset: Preset,
  details: Map<string, NodeDetails>,
  colors: Map<string, string>,
  separate = false,
) {
  const branches = Array.from(details.values(), (v) => v.branch)
  const custom =
    separate ||
    sheet.end ||
    sheet.dash ||
    sheet.align ||
    branches.some((b) => b && (b.line || b.dash || b.end || b.weight || b.color || b.position || b.floating))
  if (!custom && !branches.some((b) => b?.ties?.length)) return
  const topics = Array.from(mind.nodes.querySelectorAll<Topic>('.me-tpc'))
  const boxes = new Map(topics.map((t) => [t.nodeObj.id, bounds(t, mind.nodes)]))
  const lines = document.createDocumentFragment()
  // During live drawing the cursor traces each real branch path. Keep its
  // endpoint decorations with the path, and ties with both of their topics.
  function layer(id: string, target?: string) {
    if (!separate) return lines
    const group = svg('g', { 'data-topic': id })
    if (target) group.dataset.tie = target
    lines.append(group)
    return group
  }
  if (custom) {
    mind.lines.replaceChildren()
    mind.nodes.querySelectorAll('.subLines').forEach((svg) => svg.replaceChildren())
    for (const topic of topics) {
      const { id, parent } = topic.nodeObj
      if (!parent) continue
      const branch = details.get(id)?.branch
      if (branch?.floating && !parent.parent) continue
      let top = parent
      while (top.parent?.parent) top = top.parent
      const key = parent.parent ? top.id : id
      const options = { ...sheet, ...details.get(key)?.branch, ...branch }
      const ink = options.color ?? colors.get(key) ?? preset.palette[0]
      const w = options.weight ?? preset.weight
      const width = parent.parent && !branch?.weight ? Math.max(1, (w * 2) / 3) : w
      const a = boxes.get(parent.id)!,
        b = boxes.get(id)!
      const down = mind.direction === 3
      const left = topic.closest('.me-main')?.classList.contains('lhs')
      const line = options.line ?? (preset.line === 'classic' ? 'curve' : preset.line)
      const path = branchPaths(line).generateMainBranch.call(mind, {
        pL: a.x,
        pT: a.y,
        pW: a.w,
        pH: a.h,
        cL: b.x,
        cT: b.y,
        cW: b.w,
        cH: b.h,
        direction: down ? 'down' : left ? 'lhs' : 'rhs',
        containerHeight: mind.nodes.offsetHeight,
      })
      const x = down ? b.x + b.w / 2 : left ? b.x + b.w : b.x,
        y = down ? b.y : b.y + b.h / 2
      const angle =
        line === 'straight'
          ? (Math.atan2(
              y - (down ? a.y + a.h : a.y + a.h / 2),
              x - (down ? a.x + a.w / 2 : left ? a.x : a.x + a.w),
            ) *
              180) /
            Math.PI
          : down
            ? 90
            : left
              ? 180
              : 0
      edge(layer(id), preset.sketch ? sketchLine(path) : path, options, ink, width, x, y, angle)
    }
  }
  for (const [id, a] of boxes)
    for (const { target, label } of details.get(id)?.branch?.ties ?? []) {
      const b = boxes.get(target)
      if (b && target !== id)
        tie(layer(id, target), a, b, label, preset.palette[0], preset.text, preset.background)
    }
  mind.lines.append(lines)
}
