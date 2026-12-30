import { uid } from '../../shared/model'
import {
  arrangeNodes,
  clamp,
  duplicateNodes,
  members,
  moveItems,
  internalEdges,
  mapPoints,
  validConnection,
  removeItems,
  canvasWidth,
  type Diagram,
  type DiagramNode,
  type Point,
} from './diagram'

export const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
export type Handle = (typeof handles)[number]

export function selectionBounds(nodes: DiagramNode[]) {
  const x = Math.min(...nodes.map((n) => n.x))
  const y = Math.min(...nodes.map((n) => n.y))
  return {
    x,
    y,
    w: Math.max(...nodes.map((n) => n.x + n.w)) - x,
    h: Math.max(...nodes.map((n) => n.y + n.h)) - y,
  }
}

export function groupMembers(nodes: DiagramNode[], ids: string[]) {
  const groups = new Set(nodes.filter((n) => ids.includes(n.id) && n.groupId).map((n) => n.groupId))
  return nodes.filter((n) => ids.includes(n.id) || (n.groupId && groups.has(n.groupId))).map((n) => n.id)
}

export const transforms = [
  'move',
  'duplicate',
  'group',
  'ungroup',
  'front',
  'back',
  'forward',
  'backward',
  'left',
  'right',
  'top',
  'bottom',
  'centerX',
  'centerY',
  'spaceX',
  'spaceY',
  'resize',
  'remove',
] as const
export type Transform = (typeof transforms)[number]
type LayerAction = 'front' | 'back' | 'forward' | 'backward'

// DiagramSvg draws frames below all connectors and ordinary shapes above them.
// Preserve the other stack's slots so one step always passes a visible peer.
export function reorderLayers(nodes: DiagramNode[], selected: DiagramNode[], action: LayerAction) {
  const moving = new Set(selected)
  function order(stack: DiagramNode[]) {
    if (action === 'front' || action === 'back') {
      const direction = action === 'front' ? 1 : -1
      return stack.sort((a, b) => direction * (Number(moving.has(a)) - Number(moving.has(b))))
    }
    if (action === 'forward') stack.reverse()
    for (let i = 1; i < stack.length; i++) {
      if (moving.has(stack[i]) && !moving.has(stack[i - 1])) {
        const previous = stack[i - 1]
        stack[i - 1] = stack[i]
        stack[i] = previous
      }
    }
    return action === 'forward' ? stack.reverse() : stack
  }
  const frames = order(nodes.filter((n) => n.shape === 'group'))
  const shapes = order(nodes.filter((n) => n.shape !== 'group'))
  let frame = 0,
    shape = 0
  const result = nodes.map((n) => (n.shape === 'group' ? frames[frame++] : shapes[shape++]))
  return result.every((n, i) => n === nodes[i]) ? nodes : result
}

export function transformNodes(d: Diagram, ids: string[], action: Transform, dx = 0, dy = 0): Diagram {
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  if (action === 'move') return moveItems(d, ids, dx, dy)
  if (!selected.length) return d
  if (action === 'remove') return { ...d, ...removeItems(d, ids) }
  if (action === 'duplicate') {
    const { nodes, edges } = duplicateNodes(d, ids, dx, dy)
    return { ...d, nodes, edges }
  }
  if (action === 'resize') return resizeSelection(d, ids, 'se', dx, dy)
  if (action === 'group' || action === 'ungroup') {
    const groupId = action === 'group' ? uid() : undefined
    const nodes = d.nodes.map((n) => {
      if (!ids.includes(n.id)) return n
      const copy = { ...n }
      if (groupId) copy.groupId = groupId
      else delete copy.groupId
      return copy
    })
    return { ...d, nodes }
  }
  if (action === 'front' || action === 'back' || action === 'forward' || action === 'backward') {
    const nodes = reorderLayers(d.nodes, selected, action)
    return nodes === d.nodes ? d : { ...d, nodes }
  }
  if (action === 'spaceX' || action === 'spaceY' || action === 'centerX' || action === 'centerY')
    return { ...d, nodes: arrangeNodes(d, ids, action.endsWith('X') ? 'x' : 'y', action.startsWith('space')) }
  const box = selectionBounds(selected)
  return {
    ...d,
    nodes: d.nodes.map((n) => {
      if (!ids.includes(n.id)) return n
      if (action === 'left' || action === 'right')
        return { ...n, x: box.x + (action === 'left' ? 0 : box.w - n.w) }
      return { ...n, y: box.y + (action === 'top' ? 0 : box.h - n.h) }
    }),
  }
}

export function resizeSelection(
  d: Diagram,
  ids: string[],
  handle: Handle,
  dx: number,
  dy: number,
  proportional = false,
  centered = false,
) {
  if (d.nodes.some((n) => n.section && ids.includes(n.id))) ids = members(d.nodes, ids).map((n) => n.id)
  const selected = d.nodes.filter((n) => ids.includes(n.id))
  if (!selected.length) return d
  const box = selectionBounds(selected)
  const sheetWidth = canvasWidth(d)
  const axis = (key: 'x' | 'y', delta: number) => {
    const horizontal = key === 'x'
    const side = horizontal ? 'w' : 'h'
    const limit = horizontal ? sheetWidth : d.height
    const sign = handle.includes(horizontal ? 'w' : 'n')
      ? -1
      : handle.includes(horizontal ? 'e' : 's')
        ? 1
        : 0
    const origin = box[key] + (centered || !sign ? box[side] / 2 : sign < 0 ? box[side] : 0)
    const max = Math.min(
      origin > box[key] ? origin / (origin - box[key]) : Infinity,
      origin < box[key] + box[side] ? (limit - origin) / (box[key] + box[side] - origin) : Infinity,
    )
    const min = Math.max(...selected.map((n) => (n.graphic ? 1 : 20) / n[side]))
    return { origin, min, max, scale: 1 + ((centered ? 2 : 1) * sign * delta) / box[side] }
  }
  const x = axis('x', dx),
    y = axis('y', dy)
  let sx = clamp(x.scale, x.max, x.min),
    sy = clamp(y.scale, y.max, y.min)
  if (proportional) {
    const scale = Math.abs(x.scale - 1) >= Math.abs(y.scale - 1) ? x.scale : y.scale
    sx = sy = clamp(scale, Math.min(x.max, y.max), Math.max(x.min, y.min))
  }
  const nodes = d.nodes.map((n) => {
    if (!ids.includes(n.id)) return n
    const w = clamp(Math.round(n.w * sx), sheetWidth, n.graphic ? 1 : 20)
    const h = clamp(Math.round(n.h * sy), d.height, n.graphic ? 1 : 20)
    return {
      ...n,
      w,
      h,
      x: clamp(Math.round(x.origin + (n.x - x.origin) * sx), sheetWidth - w),
      y: clamp(Math.round(y.origin + (n.y - y.origin) * sy), d.height - h),
    }
  })
  const links = internalEdges(d, ids, selected)
  const edges = d.edges.map((e) => {
    if (!links.includes(e)) return e
    const next = mapPoints(e, ([u, v]) => [
      clamp(x.origin + (u - x.origin) * sx, sheetWidth),
      clamp(y.origin + (v - y.origin) * sy, d.height),
    ])
    return validConnection(next) ? next : e
  })
  return { ...d, nodes, edges }
}

export function alignment(d: Diagram, ids: string[], delta: Point, tolerance: number) {
  const moving = members(d.nodes, ids)
  const targets = d.nodes.filter((n) => !moving.includes(n))
  const box = selectionBounds(moving)
  const near = (key: 'x' | 'y', shift: number) => {
    const size = key === 'x' ? 'w' : 'h'
    let best = tolerance,
      adjust = 0,
      guide: number | undefined
    const offsets = [0, 0.5, 1]
    for (const target of targets) {
      for (const a of offsets)
        for (const b of offsets) {
          const mark = target[key] + target[size] * a
          const gap = mark - (box[key] + box[size] * b + shift)
          if (Math.abs(gap) < best) {
            best = Math.abs(gap)
            guide = mark
            adjust = gap
          }
        }
    }
    return { shift: Math.round(shift + adjust), guide }
  }
  return { x: near('x', delta[0]), y: near('y', delta[1]) }
}

export function placedBounds(origin: Point, here: Point, d: Diagram, shift: boolean, alt: boolean) {
  const sheetWidth = canvasWidth(d)
  const height = d.height
  let [x, y] = origin
  let dx = here[0] - x,
    dy = here[1] - y
  const maxX = alt ? Math.min(x, sheetWidth - x) : dx < 0 ? x : sheetWidth - x
  const maxY = alt ? Math.min(y, height - y) : dy < 0 ? y : height - y
  if (shift) {
    const size = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), maxX, maxY)
    dx = dx < 0 ? -size : size
    dy = dy < 0 ? -size : size
  }
  dx = clamp(dx, maxX, -maxX)
  dy = clamp(dy, maxY, -maxY)
  if (alt) {
    x -= dx
    y -= dy
    dx *= 2
    dy *= 2
  }
  return { x: Math.min(x, x + dx), y: Math.min(y, y + dy), w: Math.abs(dx), h: Math.abs(dy) }
}
