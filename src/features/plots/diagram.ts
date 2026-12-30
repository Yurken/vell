import { uid } from '../../shared/model'

export const shapes = {
  box: '模块',
  group: '分组框',
  text: '文字',
  ellipse: '运算符',
  diamond: '判断',
  stack: '特征图',
  matrix: '矩阵',
  layers: '网络层',
  dots: '类别重叠',
  clusters: '类别分离',
  image: '图片',
  pen: '画笔',
}

export const tones = {
  blue: ['#e2eefb', '#4577a3', '#214e79'],
  teal: ['#def3ec', '#428b79', '#236757'],
  amber: ['#fff0d7', '#bd8634', '#895716'],
  coral: ['#fce5e0', '#bd685e', '#99483f'],
  violet: ['#efebfb', '#8272b7', '#574587'],
  slate: ['#eef1f5', '#677485', '#354355'],
  ink: ['#ffffff', '#364251', '#182432'],
} as const

export const ports = { auto: '自动', left: '左', right: '右', top: '上', bottom: '下' }
export type Port = keyof typeof ports
export type Tone = keyof typeof tones
export type Shape = keyof typeof shapes
export const framedShape = (shape: Shape) => ['box', 'group', 'ellipse', 'diamond'].includes(shape)
export const hasCaption = (shape: Shape) => framedShape(shape) || shape === 'text'

export const symbols = [
  'document',
  'clock',
  'search',
  'extract',
  'cylinder',
  'embedding',
  'stack',
  'vector',
  'network',
  'matrix',
  'product',
  'sum',
  'bars',
  'clusters',
  'crown',
  'attention',
  'transformer',
  'lora',
] as const
export type Graphic = {
  kind: 'panel' | 'module' | 'oval' | 'type' | 'outline' | 'barsPlot' | 'linePlot' | (typeof symbols)[number]
  stroke: string
  fill: string
  ink?: string
  samples?: number[]
  radius?: number
  weight?: number
  // Closed outlines in local coordinates. The even-odd fill preserves holes.
  contours?: Point[][]
  style?: 'r' | 'b' | 'i' | 'v'
}
export type DiagramNode = {
  id: string
  x: number
  y: number
  w: number
  h: number
  shape: Shape
  label: string
  color: Tone
  size: number
  bold: boolean
  dashed: boolean
  graphic?: Graphic
  groupId?: string
  // A named section owns its children even if another frame overlaps after a move.
  section?: string
  parentId?: string
  src?: string
  points?: [number, number][]
}
export type DiagramEdge = {
  id: string
  from: string
  to: string
  ink?: string
  weight?: number
  waypoints?: Point[]
  startPoint?: Point
  endPoint?: Point
  start: Port
  end: Port
  route: 'straight' | 'elbow' | 'curve'
  arrow: 'end' | 'both' | 'none'
  label: string
  color: Tone
  dashed: boolean
}

export type Diagram = {
  kind: 'diagram'
  sketch?: boolean
  id: string
  name: string
  updated: number
  // Print width in mm is independent of the canvas coordinate system.
  width: 85 | 180
  canvasWidth?: number
  font: 'sans' | 'serif'
  height: number
  nodes: DiagramNode[]
  edges: DiagramEdge[]
}

export const nodeLimit = 512
export const edgeLimit = 320
export const penPointLimit = 2048
export const outlineScale = 10000
export const outlineLimit = 32000

export function outlinePath({ graphic, w, h }: DiagramNode) {
  return graphic?.contours
    ?.map(
      (loop) =>
        'M' +
        loop
          .map(([x, y]) =>
            [(x * w) / outlineScale, (y * h) / outlineScale].map((n) => Math.round(n * 100) / 100).join(','),
          )
          .join(' ') +
        'Z',
    )
    .join('')
}
export const sheetWidth = 1000
export const minCanvasSide = 100
export const maxCanvasSide = 20000
export const canvasWidth = (d: Pick<Diagram, 'canvasWidth'>) => d.canvasWidth ?? sheetWidth
export const validCanvasSide = (n: unknown): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n >= minCanvasSide && n <= maxCanvasSide
export const clamp = (n: number, max: number, min = 0) => Math.min(max, Math.max(min, n))
export const snap = (v: number) => Math.round(v / 5) * 5

export function newNode(shape: Shape, x: number, y: number): DiagramNode {
  const [w, h] = {
    box: [150, 70],
    ellipse: [58, 58],
    group: [340, 200],
    text: [200, 48],
    diamond: [128, 90],
    stack: [88, 100],
    layers: [125, 92],
    matrix: [88, 88],
    dots: [200, 130],
    clusters: [200, 130],
    image: [180, 120],
    pen: [60, 60],
  }[shape]
  const labels: Partial<Record<Shape, string>> = {
    box: '新模块',
    text: '文字说明',
    group: '分组',
    ellipse: '+',
    diamond: '判断',
  }
  return {
    id: uid(),
    x,
    y,
    w,
    h,
    shape,
    label: labels[shape] ?? '',
    size: shape === 'ellipse' ? 30 : 21,
    bold: shape === 'group',
    color: shape === 'text' ? 'ink' : 'blue',
    dashed: shape === 'group',
  }
}

export function newEdge(from: string, to: string): DiagramEdge {
  return {
    id: uid(),
    from,
    to,
    start: 'auto',
    end: 'auto',
    route: 'straight',
    arrow: 'end',
    color: 'slate',
    label: '',
    dashed: false,
  }
}

export type Attachment = { node: string; port?: Port } | { point: Point }

export function attach(edge: DiagramEdge, side: 'start' | 'end', target: Attachment) {
  const next = { ...edge }
  const key = side === 'start' ? 'from' : 'to'
  const point = side === 'start' ? 'startPoint' : 'endPoint'
  if ('point' in target) {
    next[key] = ''
    next[side] = 'auto'
    next[point] = target.point
  } else {
    next[key] = target.node
    next[side] = target.port ?? 'auto'
    delete next[point]
  }
  return next
}

export function validConnection(edge: DiagramEdge) {
  if (edge.from || edge.to) return edge.from !== edge.to
  const a = edge.startPoint,
    b = edge.endPoint
  return !!a && !!b && Math.hypot(b[0] - a[0], b[1] - a[1]) >= (edge.weight ? 0.25 : 2)
}

export function emptyDiagram(name = '未命名画布'): Diagram {
  return {
    id: uid(),
    updated: Date.now(),
    name,
    width: 180,
    height: 600,
    font: 'sans',
    kind: 'diagram',
    nodes: [],
    edges: [],
  }
}

export function contains(frame: DiagramNode, node: DiagramNode) {
  return (
    node.x >= frame.x &&
    node.y >= frame.y &&
    node.x + node.w <= frame.x + frame.w &&
    node.y + node.h <= frame.y + frame.h
  )
}

export function members(nodes: DiagramNode[], selected: string[]) {
  const ids = new Set(selected)
  const frames = nodes.filter((n) => !n.section && n.shape === 'group' && ids.has(n.id))
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    if (frames.some((g) => contains(g, node))) ids.add(node.id)
    if (!node.parentId) continue
    if (!children.has(node.parentId)) children.set(node.parentId, [])
    children.get(node.parentId)!.push(node.id)
  }
  for (const id of ids) for (const child of children.get(id) ?? []) ids.add(child)
  return nodes.filter((node) => ids.has(node.id))
}

// A copied subset or a partial handoff need not include all ancestor frames.
export function detachMissingParents(nodes: DiagramNode[]) {
  const frames = new Set(nodes.filter((n) => n.section).map((n) => n.id))
  return nodes.map((n) => {
    if (!n.parentId || frames.has(n.parentId)) return n
    const next = { ...n }
    delete next.parentId
    return next
  })
}

export function freePoints(e: DiagramEdge) {
  return [e.startPoint, ...(e.waypoints ?? []), e.endPoint].filter((p): p is Point => !!p)
}

export function canvasMinimum(d: Diagram) {
  const points = d.edges.flatMap(freePoints)
  const right = Math.max(minCanvasSide, ...d.nodes.map((n) => n.x + n.w - 1e-6), ...points.map(([x]) => x))
  const bottom = Math.max(minCanvasSide, ...d.nodes.map((n) => n.y + n.h - 1e-6), ...points.map(([, y]) => y))
  return { width: Math.ceil(right), height: Math.ceil(bottom) }
}

export function canvasSizeError(d: Diagram, width: number, height: number) {
  if (!validCanvasSide(width) || !validCanvasSide(height))
    return `宽度和高度应为 ${minCanvasSide} 到 ${maxCanvasSide} 之间的整数。`
  const min = canvasMinimum(d)
  if (width < min.width || height < min.height)
    return `当前内容至少需要 ${min.width} × ${min.height}，请先移动或缩小超出的元素。`
}

export function placeNode(d: Diagram, node: DiagramNode, cx: number, cy: number, round = false) {
  const width = canvasWidth(d)
  const w = Math.min(width, node.w)
  const h = Math.min(d.height, node.h)
  const x = cx - w / 2,
    y = cy - h / 2
  return {
    ...node,
    w,
    h,
    x: clamp(round ? snap(x) : x, width - w),
    y: clamp(round ? snap(y) : y, d.height - h),
  }
}

export function mapPoints(e: DiagramEdge, fn: (p: Point) => Point) {
  const next = { ...e }
  if (e.startPoint) next.startPoint = fn(e.startPoint)
  if (e.waypoints) next.waypoints = e.waypoints.map(fn)
  if (e.endPoint) next.endPoint = fn(e.endPoint)
  return next
}

// A frame carries the paths fully contained in it. Connectors that run
// outside it keep their external ends, like edges attached to other nodes.
export function internalEdges(d: Diagram, ids: string[], nodes: DiagramNode[]) {
  const selected = new Set(nodes.map((n) => n.id))
  const frames = nodes.filter((n) => n.shape === 'group' && ids.includes(n.id))
  return d.edges.filter((e) => {
    if (ids.includes(e.id)) return true
    if ((e.from && !selected.has(e.from)) || (e.to && !selected.has(e.to))) return false
    if (e.from && e.to) return true
    return frames.some((f) =>
      freePoints(e).every(([x, y]) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h),
    )
  })
}

export function moveItems(d: Diagram, ids: string[], dx: number, dy: number) {
  const width = canvasWidth(d)
  const group = members(d.nodes, ids)
  const links = internalEdges(d, ids, group)
  const points = links.flatMap(freePoints)
  if (!group.length && !points.length) return d
  const x = clamp(
    dx,
    Math.min(...group.map((n) => width - n.x - n.w), ...points.map((p) => width - p[0])),
    -Math.min(...group.map((n) => n.x), ...points.map((p) => p[0])),
  )
  const y = clamp(
    dy,
    Math.min(...group.map((n) => d.height - n.y - n.h), ...points.map((p) => d.height - p[1])),
    -Math.min(...group.map((n) => n.y), ...points.map((p) => p[1])),
  )
  return {
    ...d,
    nodes: d.nodes.map((n) => (group.includes(n) ? { ...n, x: n.x + x, y: n.y + y } : n)),
    edges: d.edges.map((e) => (links.includes(e) ? mapPoints(e, ([a, b]) => [a + x, b + y]) : e)),
  }
}

export function moveNodes(d: Diagram, ids: string[], dx: number, dy: number) {
  return moveItems(d, ids, dx, dy).nodes
}

export function duplicateNodes(d: Diagram, ids: string[], dx = 24, dy = 24) {
  const selected = members(d.nodes, ids)
  const copies = new Map(selected.map((n) => [n.id, uid()]))
  const groups = new Map<string, string>()
  const moved = moveItems(d, ids, dx, dy)
  const next = moved.nodes.flatMap((n) => {
    const id = copies.get(n.id)
    if (!id) return []
    const copy = { ...n, id }
    if (n.parentId) copy.parentId = copies.get(n.parentId) ?? n.parentId
    if (n.groupId) {
      if (!groups.has(n.groupId)) groups.set(n.groupId, uid())
      copy.groupId = groups.get(n.groupId)
    }
    return [copy]
  })
  const links = internalEdges(d, ids, selected).map((edge) => {
    const e = moved.edges[d.edges.indexOf(edge)]
    const id = uid()
    copies.set(e.id, id)
    return { ...e, id, from: copies.get(e.from) ?? e.from, to: copies.get(e.to) ?? e.to }
  })
  return {
    nodes: [...d.nodes, ...next],
    edges: [...d.edges, ...links],
    selected: ids.flatMap((id) => copies.get(id) ?? []),
  }
}

export function removeItems(d: Diagram, ids: string[]) {
  return {
    nodes: detachMissingParents(d.nodes.filter((n) => !ids.includes(n.id))),
    edges: d.edges.filter((e) => !ids.includes(e.id) && !ids.includes(e.from) && !ids.includes(e.to)),
  }
}

export function arrangeNodes(d: Diagram, ids: string[], axis: 'x' | 'y', distribute: boolean) {
  const side = axis === 'x' ? 'w' : 'h'
  const center = (n: DiagramNode) => n[axis] + n[side] / 2
  const list = d.nodes.filter((n) => ids.includes(n.id)).sort((a, b) => center(a) - center(b))
  if (list.length < 2) return d.nodes
  const start = center(list[0]),
    end = center(list.at(-1)!)
  const middle = (start + end) / 2
  const updated = new Map<string, DiagramNode>()
  list.forEach((n, i) => {
    const target = distribute ? start + (i * (end - start)) / (list.length - 1) : middle
    const delta = Math.round(target - center(n))
    const moved = moveNodes(d, [n.id], axis === 'x' ? delta : 0, axis === 'y' ? delta : 0)
    for (const item of moved) if (!d.nodes.includes(item)) updated.set(item.id, item)
  })
  return d.nodes.map((n) => updated.get(n.id) ?? n)
}

export type Point = [number, number]

export function penVertices(node: DiagramNode) {
  return node.points?.map(([x, y]): Point => [x * node.w, y * node.h]) ?? []
}

export function penNode(points: Point[], height: number, color: Tone, width = sheetWidth) {
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y)
  const x = Math.min(...xs, width - 20),
    y = Math.min(...ys, height - 20)
  const w = Math.max(20, Math.max(...xs) - x),
    h = Math.max(20, Math.max(...ys) - y)
  return {
    ...newNode('pen', x, y),
    w,
    h,
    color,
    points: points.map(([u, v]): Point => [(u - x) / w, (v - y) / h]),
  }
}

export function resized(n: DiagramNode, height: number, dx: number, dy: number, width = sheetWidth) {
  const min = n.graphic ? 1 : 20
  return { ...n, w: clamp(n.w + dx, width - n.x, min), h: clamp(n.h + dy, height - n.y, min) }
}

export function patchNode(n: DiagramNode, patch: Partial<DiagramNode>) {
  const next = { ...n, ...patch }
  if (patch.shape && patch.shape !== n.shape) {
    delete next.graphic
    delete next.section
  }
  if (patch.color && next.graphic) {
    const color = tones[patch.color]
    next.graphic = { ...next.graphic, stroke: color[n.shape === 'text' ? 2 : 1] }
  }
  return next
}

export function patchEdge(e: DiagramEdge, patch: Partial<DiagramEdge>) {
  const next = { ...e, ...patch }
  if (patch.color) delete next.ink
  if (patch.route && patch.route !== e.route) delete next.waypoints
  return next
}
