import { canvasWidth, emptyDiagram, newEdge, newNode, type Diagram } from '../plots/diagram'
import type { DiagramInput } from './visualProposal'

// Work backwards from the outputs. A link to a node still on the traversal
// stack is feedback, so it cannot increase the depth of the current branch.
function layers({ nodes, edges }: DiagramInput) {
  const depth: number[] = []
  function visit(id: number): number {
    if (depth[id] !== undefined) return depth[id]
    depth[id] = -1
    const next = edges.filter((e) => e.from === id).map((e) => visit(e.to))
    depth[id] = Math.max(-1, ...next) + 1
    return depth[id]
  }
  const ranks = nodes.map((_, i) => visit(i + 1))
  const last = Math.max(...ranks)
  const result = Array.from({ length: last + 1 }, (): number[] => [])
  ranks.forEach((rank, i) => result[last - rank].push(i + 1))
  return result
}

// Fold a long pipeline back at the edge of the sheet. Parallel modules share
// one column, centred on the flow through that row.
function arrange(levels: number[][]) {
  const columns = Math.ceil(levels.length / Math.ceil(levels.length / 4))
  const slots: { column: number; row: number; band: number; rank: number }[] = []
  let rows = 0
  for (let start = 0; start < levels.length; start += columns) {
    const band = start / columns
    const group = levels.slice(start, start + columns)
    const depth = Math.max(...group.map((level) => level.length))
    group.forEach((level, i) => {
      const column = band % 2 ? columns - i - 1 : i
      level.forEach((id, j) => {
        slots[id - 1] = { column, row: rows + (depth - level.length) / 2 + j, band, rank: start + i }
      })
    })
    rows += depth
  }
  return { slots, columns, rows }
}

function extent(text: string) {
  return Array.from(text).reduce((sum, c) => sum + (/[\u0020-\u007e]/.test(c) ? 0.6 : 1), 0)
}

// DiagramSvg scales the entire caption to its widest line. Break long names
// first so a single long label needn't shrink to a few pixels.
function wrap(text: string, width: number) {
  const lines: string[] = []
  for (const part of text.split('\n')) {
    const units = extent(part)
    const limit = Math.ceil(units / Math.max(1, Math.ceil((units * 18) / (width - 12))))
    let line = ''
    for (const word of part.match(/[A-Za-z0-9_-]+|./gsu) ?? []) {
      for (const piece of extent(word) > limit ? Array.from(word) : [word]) {
        if (line && extent(line + piece) > limit) {
          lines.push(line)
          line = ''
        }
        line += piece
      }
    }
    lines.push(line)
  }
  return lines.join('\n')
}

export function layoutDiagram(
  input: DiagramInput,
  size: Partial<Pick<Diagram, 'canvasWidth' | 'height'>> = {},
): Diagram {
  const levels = layers(input)
  let layout = arrange(levels)
  // Very wide fan-outs would make the modules unreadably small. Preserve
  // their topological order in a compact grid instead.
  if (layout.rows > 5) layout = arrange(levels.flat().map((id) => [id]))
  const { slots, columns, rows } = layout
  const diagram = emptyDiagram(input.title)
  if (size.canvasWidth !== undefined) diagram.canvasWidth = size.canvasWidth
  const sheetWidth = canvasWidth(diagram)
  // Leave space for labelled elbows. Fit new modules to a custom sheet at
  // creation time only. Resizing an existing drawing preserves its geometry.
  diagram.height = size.height ?? Math.min(800, Math.max(300, 126 + rows * 84 + (rows - 1) * 74))
  const h = Math.min(84, Math.max(20, Math.floor(diagram.height / (rows * 1.5))))
  const verticalPadding = Math.min(126, Math.floor((diagram.height - rows * h) * 0.65))
  const dx = Math.min(450, (sheetWidth - 10) / columns)
  // Leave room for a return path and its caption at either edge.
  const dy = (diagram.height - h - verticalPadding) / Math.max(1, rows - 1)
  const w = Math.max(20, Math.min(260, Math.round(dx * 0.64)))
  const margin = (sheetWidth - (columns - 1) * dx - w) / 2
  diagram.nodes = input.nodes.map((label, i) => {
    const { column, row } = slots[i]
    const x = Math.round((sheetWidth - w + (column * 2 + 1 - columns) * dx) / 2)
    const y = Math.round((diagram.height - h + (row * 2 + 1 - rows) * dy) / 2)
    const node = newNode('box', x, y)
    const inputs = input.edges.filter((e) => e.to === i + 1).length
    const output = !input.edges.some((e) => e.from === i + 1)
    node.color = output ? 'amber' : !inputs ? 'teal' : inputs > 1 ? 'violet' : 'blue'
    return { ...node, w, h, bold: output, label: wrap(label, w) }
  })
  diagram.edges = input.edges.map(({ from, to, label }) => {
    const a = slots[from - 1]
    const b = slots[to - 1]
    const edge = newEdge(diagram.nodes[from - 1].id, diagram.nodes[to - 1].id)
    edge.label = label ?? ''
    const back = b.rank < a.rank
    const distance = Math.abs(b.column - a.column)
    if (back) {
      edge.dashed = true
      edge.color = 'violet'
    }
    const outer = a.column === 0 || a.column === columns - 1
    if (back && a.band !== b.band && outer && b.row === 0 && margin >= 30 + extent(edge.label) * 10) {
      // Return along the perimeter, keeping the label clear of the forward branches.
      edge.route = 'elbow'
      edge.start = a.column === 0 ? 'left' : 'right'
      edge.end = 'top'
    } else if (distance === 1 && (Math.abs(a.row - b.row) > 1 || (a.band === b.band && a.row !== b.row))) {
      // Route through the shared gap so a connection can pass a parallel branch.
      edge.route = 'curve'
      edge.start = a.column < b.column ? 'right' : 'left'
      edge.end = a.column < b.column ? 'left' : 'right'
    } else if (a.band !== b.band) {
      edge.route = 'elbow'
      edge.start = back ? 'top' : 'bottom'
      edge.end = back ? 'bottom' : 'top'
      if (a.column === b.column && (back || Math.abs(a.band - b.band) > 1))
        edge.start = edge.end = a.column < columns / 2 ? 'right' : 'left'
    } else if (back || distance > 1 || extent(edge.label) * 19 > dx - w - 8) {
      // A long label or a skip connection needs a lane outside the boxes.
      const above = rows === 1 ? !back : a.row + b.row < rows - 1
      edge.start = edge.end = above ? 'top' : 'bottom'
      edge.route = rows === 1 || Math.min(a.row, b.row) === rows - 1 ? 'curve' : 'elbow'
    }
    return edge
  })
  return diagram
}
