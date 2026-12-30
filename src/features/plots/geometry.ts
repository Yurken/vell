import { sheetWidth, type DiagramEdge, type DiagramNode } from './diagram'

type Anchor = Pick<DiagramNode, 'x' | 'y' | 'w' | 'h' | 'shape'>
type Point = { x: number; y: number }
type Side = Exclude<DiagramEdge['start'], 'auto'>
const normal = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}
const center = (n: Anchor) => ({ x: n.x + n.w / 2, y: n.y + n.h / 2 })
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y)
const coords = (p: Point) => Number(p.x.toFixed(3)) + ',' + Number(p.y.toFixed(3))
const offset = (p: Point, side: Side, d: number) => ({
  x: p.x + d * normal[side].x,
  y: p.y + d * normal[side].y,
})
const port = (n: Anchor, side: Side) => offset(center(n), side, (normal[side].x ? n.w : n.h) / 2)

// Intersect a ray from the centre with the actual silhouette. Normalising
// by the two radii gives the L2, L1 and L-infinity unit balls respectively.
function boundary(n: Anchor, target: Point) {
  const c = center(n)
  if (!n.w || !n.h) return c
  const dx = target.x - c.x,
    dy = target.y - c.y
  const u = (Math.abs(dx) * 2) / n.w,
    v = (Math.abs(dy) * 2) / n.h
  const ratio = n.shape === 'ellipse' ? Math.hypot(u, v) : n.shape === 'diamond' ? u + v : Math.max(u, v)
  return ratio ? { x: c.x + dx / ratio, y: c.y + dy / ratio } : c
}

// Leave a margin for a return path unless the user picked an outward port at the sheet edge.
function clearance(p: Point, side: Side, height: number, width: number) {
  return Math.max(6, { left: p.x, right: width - p.x, top: p.y, bottom: height - p.y }[side] - 8)
}

function outside(a: Anchor, b: Anchor, horizontal: boolean, height: number, width: number): Side {
  if (horizontal) return Math.min(a.x, b.x) > width - Math.max(a.x + a.w, b.x + b.w) ? 'left' : 'right'
  return Math.min(a.y, b.y) > height - Math.max(a.y + a.h, b.y + b.h) ? 'top' : 'bottom'
}

function ports(a: Anchor, b: Anchor, height: number, width: number): [Side, Side] {
  const dx = center(b).x - center(a).x,
    dy = center(b).y - center(a).y
  const gapX = Math.abs(dx) - (a.w + b.w) / 2,
    gapY = Math.abs(dy) - (a.h + b.h) / 2
  if (gapX > 0 && (gapY <= 0 || Math.abs(dx) >= Math.abs(dy)))
    return dx > 0 ? ['right', 'left'] : ['left', 'right']
  if (gapY > 0) return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom']
  if (!dx && !dy) return [outside(a, b, true, height, width), outside(a, b, false, height, width)]
  const side = outside(a, b, Math.abs(dy) > Math.abs(dx), height, width)
  return [side, side]
}

function bends(
  a: Anchor,
  b: Anchor,
  start: Side,
  end: Side,
  p: Point,
  q: Point,
  height: number,
  width: number,
): Point[] {
  const horizontal = !!normal[start].x
  const u = horizontal ? 'x' : 'y',
    v = horizontal ? 'y' : 'x'
  const at = (i: number, j: number) => (horizontal ? { x: i, y: j } : { x: j, y: i })
  const forward = (q[u] - p[u]) * normal[start][u]
  const first = offset(p, start, Math.min(24, clearance(p, start, height, width)))
  const last = offset(q, end, Math.min(24, clearance(q, end, height, width)))
  if (normal[end][v]) {
    if (forward > 0 && (p[v] - q[v]) * normal[end][v] > 0) return [at(q[u], p[v])]
    return [first, at(first[u], last[v]), last]
  }
  if (p[v] !== q[v] && start === end) {
    const lane = normal[start][u] < 0 ? Math.min(first[u], last[u]) : Math.max(first[u], last[u])
    return [at(lane, p[v]), at(lane, q[v])]
  }
  if (start !== end && forward > 0) {
    if (p[v] === q[v]) return []
    const mid = (p[u] + q[u]) / 2
    return [at(mid, p[v]), at(mid, q[v])]
  }
  // Both ports point away, or a same-side return would double back on itself.
  const side = outside(a, b, !horizontal, height, width)
  const lane =
    normal[side][v] < 0
      ? Math.min(port(a, side)[v], port(b, side)[v]) - 24
      : Math.max(port(a, side)[v], port(b, side)[v]) + 24
  return [first, at(first[u], lane), at(last[u], lane), last]
}

function arrow(tip: Point, previous: Point, maxRatio: number, weight?: number) {
  const d = distance(tip, previous)
  if (!d) return ''
  const k = Math.min((weight ? Math.max(2, weight * 5) : 10) / d, maxRatio)
  const dx = (previous.x - tip.x) * k,
    dy = (previous.y - tip.y) * k
  const base = (sign: number) => ({ x: tip.x + dx - dy * sign, y: tip.y + dy + dx * sign })
  return 'M' + coords(tip) + 'L' + coords(base(0.45)) + 'L' + coords(base(-0.45)) + 'Z'
}

function midpoint(points: Point[]) {
  const lengths = points.slice(1).map((p, i) => distance(p, points[i]))
  let remaining = lengths.reduce((a, b) => a + b, 0) / 2
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const a = points[i],
        b = points[i + 1],
        t = lengths[i] ? remaining / lengths[i] : 0
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }
    }
    remaining -= lengths[i]
  }
  return points[0]
}

function anchor(node: DiagramNode | undefined, point?: [number, number]): Anchor {
  if (node) return node
  if (!point) throw Error('连线端点缺失')
  return { shape: 'box', x: point[0], y: point[1], w: 0, h: 0 }
}

export function connector(
  from: DiagramNode | undefined,
  to: DiagramNode | undefined,
  edge: DiagramEdge,
  height = 600,
  width = sheetWidth,
) {
  const a = anchor(from, edge.startPoint)
  const b = anchor(to, edge.endPoint)
  const [autoStart, autoEnd] = ports(a, b, height, width)
  const start = edge.start === 'auto' ? autoStart : edge.start
  const end = edge.end === 'auto' ? autoEnd : edge.end
  let p = port(a, start),
    q = port(b, end)
  let points: Point[] = []
  if (edge.route === 'straight') {
    const source = edge.start === 'auto' ? center(a) : p
    const target = edge.end === 'auto' ? center(b) : q
    const from = edge.start === 'auto' ? boundary(a, target) : p
    const to = edge.end === 'auto' ? boundary(b, source) : q
    // Once the silhouettes overlap, don't draw a reversed line through the two nodes.
    if ((to.x - from.x) * (target.x - source.x) + (to.y - from.y) * (target.y - source.y) > 0) {
      p = from
      q = to
      points = [p, q]
    }
  }
  const curve = edge.route === 'curve'
  if (curve) {
    const gap = (q.x - p.x) * normal[start].x + (q.y - p.y) * normal[start].y
    const facing = start !== end && normal[start].x === -normal[end].x
    const reach = Math.min(
      132,
      Math.max(22, distance(p, q) * 0.42),
      clearance(p, start, height, width),
      clearance(q, end, height, width),
      facing && gap > 0 ? gap / 2 : Infinity,
    )
    points = [p, offset(p, start, reach), offset(q, end, reach), q]
  }
  if (!points.length) points = [p, ...bends(a, b, start, end, p, q, height, width), q]
  if (edge.waypoints?.length && !curve) points = [p, ...edge.waypoints.map(([x, y]) => ({ x, y })), q]
  const ratio = points.length === 2 && edge.arrow === 'both' ? 0.45 : 0.85
  const middle = curve
    ? {
        x: (p.x + 3 * points[1].x + 3 * points[2].x + q.x) / 8,
        y: (p.y + 3 * points[1].y + 3 * points[2].y + q.y) / 8,
      }
    : midpoint(points)
  return {
    path: curve
      ? 'M' + coords(p) + 'C' + points.slice(1).map(coords).join(' ')
      : 'M' + points.map(coords).join('L'),
    head: edge.arrow === 'none' ? '' : arrow(q, points[points.length - 2], ratio, edge.weight),
    tail: edge.arrow === 'both' ? arrow(p, points[1], ratio, edge.weight) : '',
    start: p,
    end: q,
    ...middle,
  }
}
