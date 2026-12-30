import {
  canvasWidth,
  detachMissingParents,
  clamp,
  outlinePath,
  outlineScale,
  penVertices,
  type Diagram,
  type DiagramEdge,
  type DiagramNode,
  type Point,
} from './diagram'
import { connector } from './geometry'

export type DrawingOptions = { cursors: number; speed: number }
export type DrawingJob = { target: Diagram; before?: Diagram; replay?: boolean; pending?: boolean }
export type Position = { x: number; y: number }
type Item = DiagramNode | DiagramEdge
type Stroke = ReturnType<typeof connector>
export type Step = {
  id: string
  from: Position
  to: Position
  item: Item
  prior?: DiagramNode
  line?: Stroke
  inkPath?: string
  remove?: boolean
}
export type Motion = Step & { cursor: number; origin: Position }
export type DrawingResult = {
  diagram: Diagram
  outcome: 'completed' | 'taken_over'
  cursors: number
  completed: number
  total: number
}
const center = (node: DiagramNode) => ({ x: node.x + node.w / 2, y: node.y + node.h / 2 })
const byId = <T extends Item>(items: T[]) => new Map(items.map((item) => [item.id, item]))
const same = (old: Item | undefined, next: Item) =>
  old === next || JSON.stringify(old) === JSON.stringify(next)

function penStep(item: DiagramNode): Step | undefined {
  const loops = item.graphic?.contours
  const points = item.shape === 'pen' ? penVertices(item) : []
  if (!loops && !points.length) return
  const pos = ([u, v]: Point) => ({
    x: item.x + (loops ? (u * item.w) / outlineScale : u),
    y: item.y + (loops ? (v * item.h) / outlineScale : v),
  })
  return {
    id: item.id,
    item,
    from: pos(loops ? loops[0][0] : points[0]),
    to: pos(loops ? loops.at(-1)![0] : points.at(-1)!),
    inkPath: loops ? outlinePath(item) : 'M' + points.join(' '),
  }
}

function steps({ target, before }: DrawingJob) {
  const prior = byId(before?.nodes ?? [])
  const nodes = byId(target.nodes)
  const links = byId(target.edges)
  const oldLinks = byId(before?.edges ?? [])
  const retained = Array.from(prior.keys()).filter((id) => nodes.has(id))
  let rank = 0
  const remove: Step[] = [],
    frames: Step[] = [],
    shapes: Step[] = [],
    edges: Step[] = [],
    cleanup: Step[] = []
  // Free paths can cross several regions. Bindings and layering are resolved
  // from the final geometry, and drawn only once all their anchors exist.
  function link(item: DiagramEdge, drop = false): Step {
    const items = drop ? prior : nodes
    const d = drop ? before! : target
    const line = connector(items.get(item.from), items.get(item.to), item, d.height, canvasWidth(d))
    return { id: item.id, item, line, from: line.start, to: line.end, remove: drop }
  }
  for (const e of oldLinks.values()) if (!links.has(e.id)) remove.push(link(e, true))
  for (const n of nodes.values()) {
    const prev = prior.get(n.id)
    const sameLayer = prev && retained[rank++] === n.id
    if (sameLayer && same(prev, n)) continue
    const draw = !prev && n.shape !== 'text'
    const layer = n.shape === 'group' ? frames : shapes
    const stroke = !prev && penStep(n)
    if (stroke) {
      layer.push(stroke)
      continue
    }
    layer.push({
      id: n.id,
      item: n,
      prior: prev,
      from: prev ? center(prev) : draw ? { x: n.x, y: n.y } : { x: n.x, y: n.y + n.h / 2 },
      to: draw ? { x: n.x + n.w, y: n.y + n.h } : center(n),
    })
  }
  for (const e of links.values()) if (!same(oldLinks.get(e.id), e)) edges.push(link(e))
  // Remove detached nodes last so a retargeted edge never loses its source.
  for (const n of prior.values())
    if (!nodes.has(n.id)) cleanup.push({ id: n.id, item: n, remove: true, from: center(n), to: center(n) })
  return [remove, frames, shapes, edges, cleanup].filter((group) => group.length)
}

export function cursorCount(total: number, requested: number) {
  const auto = total <= 4 ? 1 : total <= 11 ? 2 : total <= 32 ? 3 : total <= 90 ? 4 : total <= 200 ? 6 : 8
  return Math.min(Math.max(1, total), requested || auto)
}

// Pace real strokes against the last model interval. No generated frames or
// timers block the next batch. A complete proposal always takes the fast path.
export function previewPace(total: number, interval?: number) {
  const count = Math.max(1, total)
  const automatic = cursorCount(count, 0)
  if (interval === undefined) return { cursors: automatic, duration: Math.min(300, 1100 / count) }
  const target = clamp(interval * 0.94, 60000, 900)
  const cursors = clamp(Math.round((count * 800) / target), automatic, 1)
  return { cursors, duration: clamp(target / Math.ceil(count / cursors), 1050, 65) }
}

// Recursively split along the longest side. Keep a balanced queue per region,
// so a cursor stays near its last action and no two cursors own the same item.
function regions(group: Step[], count: number): Step[][] {
  if (count === 1) return [group.sort((a, b) => a.from.y - b.from.y || a.from.x - b.from.x)]
  const spread = (key: keyof Position) => {
    const values = group.map((s) => s.from[key])
    return Math.max(...values) - Math.min(...values)
  }
  const key = spread('x') >= spread('y') ? 'x' : 'y'
  const left = Math.floor(count / 2)
  const split = Math.round((group.length * left) / count)
  group.sort((a, b) => a.from[key] - b.from[key])
  return [...regions(group.slice(0, split), left), ...regions(group.slice(split), count - left)]
}

function schedule(pending: Step[][], count: number) {
  return pending.flatMap((group) => {
    const lanes = regions(group.slice(), Math.min(count, group.length))
    return Array.from({ length: Math.max(...lanes.map((l) => l.length)) }, (_, i) =>
      lanes.flatMap((l) => l[i] ?? []),
    )
  })
}

export const blankSheet = (d: Diagram): Diagram => ({ ...d, nodes: [], edges: [] })

// Reconcile the visible sheet at handoff, the user's edition, and the unpainted plan.
// Never put a deleted object back or overwrite an object the user changed.
export function continueDiagram(sheet: Diagram, edited: Diagram, target: Diagram): Diagram {
  if (sheet.id !== edited.id || edited.id !== target.id) throw Error('画布已切换，无法继续绘制。')
  const oldEdges = byId(sheet.edges)
  const anchors = new Set(
    edited.edges.filter((e) => !same(oldEdges.get(e.id), e)).flatMap((e) => [e.from, e.to]),
  )
  function merge<T extends Item>(base: T[], current: T[], goal: T[]) {
    const original = byId(base)
    const planned = byId(goal)
    const present = byId(current)
    const result = new Map<string, T>()
    for (const item of goal) {
      if (!original.has(item.id)) result.set(item.id, item)
    }
    for (const item of current) {
      const next = planned.get(item.id)
      if (!same(original.get(item.id), item) || (!next && anchors.has(item.id))) result.set(item.id, item)
      else if (next) result.set(item.id, next)
    }
    const retained = base.filter((n) => present.has(n.id))
    const reordered = current.filter((n) => original.has(n.id)).some((n, i) => n.id !== retained[i].id)
    // Keep the planned stacking order for unseen elements, even if a lower
    // layer was still waiting for a cursor when control changed hands.
    const order = goal.filter((n) => result.has(n.id))
    if (!reordered && current.every((n) => planned.has(n.id) || !result.has(n.id)))
      return order.map((n) => result.get(n.id)!)
    const manual = current.filter((n) => result.has(n.id)).map((n) => result.get(n.id)!)
    let pos = 0
    return [...order.map((n) => (present.has(n.id) ? manual[pos++] : n)), ...manual.slice(pos)]
  }
  const nodes = detachMissingParents(merge(sheet.nodes, edited.nodes, target.nodes))
  const ids = byId(nodes)
  const edges = merge(sheet.edges, edited.edges, target.edges).filter(
    (e) => (!e.from || ids.has(e.from)) && (!e.to || ids.has(e.to)),
  )
  return { ...edited, nodes, edges }
}

// Report substantial overlaps between ordinary labelled blocks. Artwork,
// containers and text overlays are deliberately allowed to overlap.
export function overlappingBlocks(d: Diagram) {
  const pairs: number[][] = []
  const blocks = d.nodes
    .map((n, i) => ({ n, i: i + 1 }))
    .filter(({ n }) => n.shape === 'box' && n.label.trim())
  for (const [index, { n: a, i }] of blocks.entries()) {
    for (const { n: b, i: j } of blocks.slice(index + 1)) {
      const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
      const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      if (w > 0 && h > 0 && w * h > 0.15 * Math.min(a.w * a.h, b.w * b.h)) pairs.push([i, j])
      if (pairs.length === 8) return pairs
    }
  }
  return pairs
}

// Only an explicit handoff or completion publishes the working copy.
export class DrawingQueue {
  private groups: Step[][]
  private finished = new Set<string>()
  private positions = new Map<number, Position>()
  private priorSteps = 0
  private batches: Step[][]
  private nodes: Map<string, DiagramNode>
  private edges: Map<string, DiagramEdge>
  total: number
  get duration() {
    return Math.min(790, Math.max(115, 96000 / Math.max(1, this.total)))
  }
  readonly initial: Diagram
  cursors: number
  batch: Motion[] = []
  sheet: Diagram
  constructor(
    readonly job: DrawingJob,
    private count: number,
  ) {
    this.initial =
      job.before && (job.before.nodes.length || job.before.edges.length) ? job.before : blankSheet(job.target)
    this.nodes = byId(this.initial.nodes)
    this.edges = byId(this.initial.edges)
    this.groups = steps(job)
    this.total = this.groups.reduce((n, g) => n + g.length, 0)
    this.cursors = cursorCount(this.total, count)
    this.batches = schedule(this.groups, this.cursors)
    this.sheet = this.total ? this.initial : job.target
    this.next()
  }
  get completed() {
    return this.priorSteps + this.finished.size
  }
  resume(edited: Diagram, check: (target: Diagram) => void) {
    const target = continueDiagram(this.sheet, edited, this.job.target)
    check(target)
    this.job.before = edited
    this.job.target = target
    const next = new DrawingQueue(this.job, this.count)
    next.priorSteps = this.completed
    next.total += next.priorSteps
    next.positions = this.positions
    next.changeCount(this.count)
    return next
  }
  // The next model call can arrive while a cursor is mid-stroke. Keep its
  // motion, completed work and cursor positions intact. Only schedule the delta.
  append(target: Diagram, last: boolean) {
    if (!this.job.pending || target.id !== this.job.target.id) throw Error('本轮绘图已结束。')
    const prior = this.job.target
    if (
      !prior.nodes.every((n, i) => target.nodes[i] === n) ||
      !prior.edges.every((e, i) => target.edges[i] === e)
    )
      throw Error('续画只能追加新图元。')
    const additions = steps({ before: this.job.target, target })
    if (!additions.length) throw Error('本批未添加新图元。')
    this.groups.push(...additions)
    this.total += additions.reduce((n, g) => n + g.length, 0)
    this.cursors = cursorCount(this.total, this.count)
    this.batches.push(...schedule(additions, this.cursors))
    this.job.target = target
    this.job.pending = !last
    if (!this.batch.length) this.next()
  }
  private next() {
    const batch = this.batches.shift() ?? []
    this.batch = batch.map((step, cursor) => {
      const origin = this.positions.get(cursor) ?? { x: step.from.x - 24, y: step.from.y - 16 }
      return { ...step, origin, cursor }
    })
  }
  changeCount(count: number) {
    this.count = count
    this.cursors = cursorCount(this.total, count)
    const remaining = this.groups
      .map((group) => group.filter((step) => !this.finished.has(step.id)))
      .filter((group) => group.length)
    this.batches = schedule(remaining, this.cursors)
    this.next()
  }
  advance() {
    for (const { item, cursor, to, remove } of this.batch) {
      this.positions.set(cursor, to)
      this.finished.add(item.id)
      if ('shape' in item) {
        if (remove) this.nodes.delete(item.id)
        else this.nodes.set(item.id, item)
      } else if (remove) this.edges.delete(item.id)
      else this.edges.set(item.id, item)
    }
    const target = this.job.target
    // Preserve the document's z-order, independent of completion order.
    const order = <T extends Item>(items: T[], table: Map<string, T>) => {
      const ids = new Set(items.map((item) => item.id))
      return [
        ...items.flatMap((item) => table.get(item.id) ?? []),
        ...Array.from(table.values()).filter((item) => !ids.has(item.id)),
      ]
    }
    this.next()
    this.sheet = {
      ...target,
      ...(this.batch.length && {
        canvasWidth: Math.max(canvasWidth(target), canvasWidth(this.initial)),
        height: Math.max(target.height, this.initial.height),
      }),
      nodes: detachMissingParents(order(target.nodes, this.nodes)),
      edges: order(target.edges, this.edges),
    }
  }
  result(takeOver = false): DrawingResult {
    return {
      diagram: takeOver || !this.batch.length ? this.sheet : this.job.target,
      outcome: takeOver ? 'taken_over' : 'completed',
      cursors: this.cursors,
      completed: takeOver ? this.completed : this.total,
      total: this.total,
    }
  }
}

export function interpolate(a: Position, b: Position, t: number): Position {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

export function progressAt(elapsed: number) {
  const travel = clamp(elapsed / 0.3, 1)
  const action = clamp((elapsed - 0.3) / 0.54, 1)
  return {
    travel: 1 - (1 - travel) ** 3,
    action: action * action * (3 - 2 * action),
    typing: clamp((elapsed - 0.59) / 0.4, 1),
  }
}

export function intermediate(sheet: Diagram, batch: Motion[], time: number) {
  if (time < 0.3) return sheet
  const { action, typing } = progressAt(time)
  const active = new Map<string, DiagramNode>()
  const hidden = new Set<string>()
  const typingLinks: DiagramEdge[] = []
  for (const { item, prior, remove, line, inkPath } of batch) {
    if (remove || (inkPath && action < 1)) continue
    const label = (value: string, t: number) => {
      const letters = Array.from(value)
      return letters.slice(0, Math.ceil(t * letters.length)).join('')
    }
    if ('shape' in item) {
      const start = prior ?? { ...item, w: 0, h: 0 }
      const n = {
        ...item,
        ...interpolate(start, item, action),
        w: Math.max(1, start.w + (item.w - start.w) * action),
        h: Math.max(1, start.h + (item.h - start.h) * action),
      }
      if (!prior && item.shape === 'text') {
        n.w = item.w
        n.h = item.h
      }
      if (prior?.label !== item.label) n.label = label(item.label, item.shape === 'text' ? action : typing)
      active.set(item.id, n)
    } else if (line) {
      hidden.add(item.id)
      if (action >= 1) typingLinks.push({ ...item, label: label(item.label, clamp((time - 0.84) / 0.16, 1)) })
    }
  }
  if (!active.size && !typingLinks.length && !sheet.edges.some((e) => hidden.has(e.id))) return sheet
  const nodes = sheet.nodes.map((n) => {
    const next = active.get(n.id)
    active.delete(n.id)
    return next ?? n
  })
  return {
    ...sheet,
    nodes: [...nodes, ...active.values()],
    edges: [...sheet.edges.filter((e) => !hidden.has(e.id)), ...typingLinks],
  }
}
