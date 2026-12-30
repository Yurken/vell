import { uid } from '../../shared/model'
import {
  attach,
  clamp,
  moveItems,
  freePoints,
  mapPoints,
  newEdge,
  penPointLimit,
  canvasWidth,
  placeNode,
  snap,
  validConnection,
  type Attachment,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type Point,
  type Port,
} from './diagram'
import { alignment, placedBounds, resizeSelection, type Handle } from './diagramTransforms'

export function extendStroke(points: Point[], here: Point, release = false) {
  const last = points.at(-1)!
  const distance = Math.hypot(last[0] - here[0], last[1] - here[1])
  if (!distance || (!release && distance < 2)) return points
  // Leave room for the rest of a long gesture without losing its endpoints.
  const kept = points.length < penPointLimit ? points : points.filter((_, i) => i % 2 === 0 || i === points.length - 1)
  return [...kept, here]
}

export type Drag = {
  action: 'move' | 'resize' | 'box' | 'draw' | 'pan' | 'connect' | 'place' | 'erase' | 'edge' | 'waypoint'
  rect: DOMRect
  origin: Point
  here: Point
  ids: string[]
  stroke?: Point[]
  node?: DiagramNode
  edge?: DiagramEdge
  waypoint?: number
  endpoint?: 'start' | 'end'
  handle?: Handle
  scroll?: Point
  copied?: Diagram
  shift?: boolean
  alt?: boolean
  free?: boolean
  pointer: number
}

export function connectionTarget(d: Diagram, point: Point, skip?: string): Attachment {
  const [x, y] = point
  const node = d.nodes.findLast(
    (n) =>
      n.id !== skip &&
      n.shape !== 'group' &&
      n.shape !== 'pen' &&
      x >= n.x - 9 &&
      x <= n.x + n.w + 9 &&
      y >= n.y - 9 &&
      y <= n.y + n.h + 9,
  )
  if (!node) return { point }
  const candidates: [Port, number, number][] = [
    ['left', node.x, node.y + node.h / 2],
    ['right', node.x + node.w, node.y + node.h / 2],
    ['top', node.x + node.w / 2, node.y],
    ['bottom', node.x + node.w / 2, node.y + node.h],
  ]
  const port = candidates.find(([, a, b]) => Math.hypot(a - x, b - y) < 12)?.[0] ?? 'auto'
  return { node: node.id, port }
}

export function constrainLine(origin: Point, here: Point, d: Diagram): Point {
  const dx = here[0] - origin[0],
    dy = here[1] - origin[1]
  const angle = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4
  const distance = Math.hypot(dx, dy)
  return [
    clamp(Math.round(origin[0] + distance * Math.cos(angle)), canvasWidth(d)),
    clamp(Math.round(origin[1] + distance * Math.sin(angle)), d.height),
  ]
}

export function linkAt(d: Diagram, drag: Drag) {
  const edge = drag.edge!
  const side = drag.endpoint ?? 'end'
  const opposite = side === 'start' ? edge.to : edge.from
  const here = drag.shift ? constrainLine(drag.origin, drag.here, d) : drag.here
  const target = drag.free ? { point: here } : connectionTarget(d, here, opposite)
  return attach(edge, side, target)
}

export function withLink(d: Diagram, link: DiagramEdge) {
  if (!validConnection(link)) return d
  const edges = d.edges.some((e) => e.id === link.id)
    ? d.edges.map((e) => (e.id === link.id ? link : e))
    : [...d.edges, link]
  return { ...d, edges }
}

export function startLink(target: Attachment, arrow: DiagramEdge['arrow']) {
  return attach({ ...newEdge('', ''), arrow }, 'start', target)
}

export function moveLine(edge: DiagramEdge, dx: number, dy: number, d: Diagram) {
  const points = freePoints(edge)
  if (!points.length) return edge
  const x = clamp(
    dx,
    canvasWidth(d) - Math.max(...points.map((p) => p[0])),
    -Math.min(...points.map((p) => p[0])),
  )
  const y = clamp(dy, d.height - Math.max(...points.map((p) => p[1])), -Math.min(...points.map((p) => p[1])))
  const move = (p: Point): Point => [p[0] + x, p[1] + y]
  return mapPoints(edge, move)
}

export function duplicateLine(d: Diagram, edge: DiagramEdge) {
  const copy = { ...moveLine(edge, 24, 24, d), id: uid() }
  return { diagram: withLink(d, copy), id: copy.id }
}

type Preview = { diagram: Diagram; guideX?: number; guideY?: number; target?: string }
export function preview(d: Diagram, drag: Drag, snapping: boolean): Preview {
  const { origin, here, ids, action, node, shift, alt } = drag
  const delta = (v: number) => (drag.free ? v : snap(v))
  let dx = delta(here[0] - origin[0]),
    dy = delta(here[1] - origin[1])
  if (action === 'connect') {
    if (Math.hypot(dx, dy) < 3) return { diagram: d }
    const edge = linkAt(d, drag)
    return { diagram: withLink(d, edge), target: drag.endpoint === 'start' ? edge.from : edge.to }
  }
  if (action === 'waypoint' && drag.edge?.waypoints) {
    const waypoints = drag.edge.waypoints.map((p, i) => (i === drag.waypoint ? here : p))
    return { diagram: withLink(d, { ...drag.edge, waypoints }) }
  }
  if (action === 'resize') return { diagram: resizeSelection(d, ids, drag.handle!, dx, dy, shift, alt) }
  if (action === 'move' || action === 'edge') {
    const fixed = shift ? (Math.abs(dx) >= Math.abs(dy) ? 'y' : 'x') : undefined
    if (fixed === 'x') dx = 0
    if (fixed === 'y') dy = 0
    if (action === 'edge') return { diagram: withLink(d, moveLine(drag.edge!, dx, dy, d)) }
    const source = drag.copied ?? d
    const match =
      source.nodes.some((n) => ids.includes(n.id)) && snapping && !drag.free && (dx || dy)
        ? alignment(source, ids, [dx, dy], (5 * canvasWidth(d)) / drag.rect.width)
        : null
    const mx = fixed === 'x' ? 0 : (match?.x.shift ?? dx)
    const my = fixed === 'y' ? 0 : (match?.y.shift ?? dy)
    return {
      diagram: moveItems(source, ids, mx, my),
      guideX: fixed === 'x' ? undefined : match?.x.guide,
      guideY: fixed === 'y' ? undefined : match?.y.guide,
    }
  }
  if (action !== 'place' || !node) return { diagram: d }
  const box = placedBounds(origin, here, d, !!shift, !!alt)
  const placed =
    box.w >= 20 && box.h >= 20 ? { ...node, ...box } : placeNode(d, node, origin[0], origin[1], true)
  return { diagram: { ...d, nodes: [...d.nodes, placed] } }
}
