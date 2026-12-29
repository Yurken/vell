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
  src?: string
  points?: [number, number][]
}
export type DiagramEdge = {
  id: string
  from: string
  to: string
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
  width: 85 | 180
  font: 'sans' | 'serif'
  height: number
  nodes: DiagramNode[]
  edges: DiagramEdge[]
}

export const nodeLimit = 160
export const edgeLimit = 320
export const sheetWidth = 1000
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
  const groups = nodes.filter((node) => selected.includes(node.id) && node.shape === 'group')
  return nodes.filter((node) => selected.includes(node.id) || groups.some((g) => contains(g, node)))
}

export function moveNodes(d: Diagram, ids: string[], dx: number, dy: number) {
  const group = members(d.nodes, ids)
  const x = clamp(
    dx,
    Math.min(...group.map((n) => sheetWidth - n.x - n.w)),
    -Math.min(...group.map((n) => n.x)),
  )
  const y = clamp(
    dy,
    Math.min(...group.map((n) => d.height - n.y - n.h)),
    -Math.min(...group.map((n) => n.y)),
  )
  return d.nodes.map((n) => (group.includes(n) ? { ...n, x: n.x + x, y: n.y + y } : n))
}

export function duplicateNodes(d: Diagram, ids: string[]) {
  const selected = members(d.nodes, ids)
  const copies = new Map(selected.map((n) => [n.id, uid()]))
  const next = moveNodes(d, ids, 24, 24).flatMap((n) =>
    copies.has(n.id) ? [{ ...n, id: copies.get(n.id)! }] : [],
  )
  const links = d.edges.flatMap((e) => {
    const from = copies.get(e.from),
      to = copies.get(e.to)
    return from && to ? [{ ...e, id: uid(), from, to }] : []
  })
  return {
    nodes: [...d.nodes, ...next],
    edges: [...d.edges, ...links],
    selected: ids.flatMap((id) => copies.get(id) ?? []),
  }
}

export function removeItems(d: Diagram, ids: string[]) {
  return {
    nodes: d.nodes.filter((n) => !ids.includes(n.id)),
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

export function penNode(points: Point[], height: number, color: Tone) {
  const xs = points.map(([x]) => x),
    ys = points.map(([, y]) => y)
  const x = Math.min(...xs, sheetWidth - 20),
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

export function resized(n: DiagramNode, height: number, dx: number, dy: number) {
  return { ...n, w: clamp(n.w + dx, sheetWidth - n.x, 20), h: clamp(n.h + dy, height - n.y, 20) }
}
