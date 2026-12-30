import { validPlotData } from '../backup/plotGuard'
import { uid } from '../../shared/model'
import {
  attach,
  clamp,
  duplicateNodes,
  detachMissingParents,
  internalEdges,
  members,
  validConnection,
  newNode,
  canvasWidth,
  placeNode,
  type Diagram,
  type Point,
} from './diagram'
import { connector } from './geometry'
import { moveLine } from './diagramGestures'
import { selectionBounds } from './diagramTransforms'

const format = 'application/x-vell-diagram'
export function copySelection(data: DataTransfer, d: Diagram, ids: string[]) {
  const nodes = detachMissingParents(members(d.nodes, ids))
  const selected = new Set(nodes.map((n) => n.id))
  const edges = internalEdges(d, ids, nodes)
    .map((edge) => {
      if ((!edge.from || selected.has(edge.from)) && (!edge.to || selected.has(edge.to))) return edge
      const { start, end } = connector(
        d.nodes.find((n) => n.id === edge.from),
        d.nodes.find((n) => n.id === edge.to),
        edge,
        d.height,
        canvasWidth(d),
      )
      let copy = edge
      if (edge.from && !selected.has(edge.from)) copy = attach(copy, 'start', { point: [start.x, start.y] })
      if (edge.to && !selected.has(edge.to)) copy = attach(copy, 'end', { point: [end.x, end.y] })
      return copy
    })
    .filter(validConnection)
  if (!nodes.length && !edges.length) return []
  data.setData(format, JSON.stringify({ ...d, name: '', nodes, edges }))
  data.setData(
    'text/plain',
    [...nodes, ...edges]
      .map((n) => n.label)
      .filter(Boolean)
      .join('\n'),
  )
  return [...selected, ...edges.map((e) => e.id)]
}

export function pasteSelection(data: DataTransfer, d: Diagram, center: Point) {
  const raw = data.getData(format)
  if (!raw) {
    const value = data.getData('text/plain')
    if (!value.trim()) return
    if (value.length > 500) throw Error('请将文字分成每段不超过 500 个字符的文本框。')
    const n = placeNode(d, newNode('text', 0, 0), ...center)
    n.label = value
    return { diagram: { ...d, nodes: [...d.nodes, n] }, ids: [n.id] }
  }
  if (raw.length > 12 * 1024 * 1024) throw Error('图形过大。')
  const source: Diagram = JSON.parse(raw)
  if (source?.kind !== 'diagram' || !validPlotData({ plots: [source] })) throw Error('无法粘贴无效的绘图。')
  if (!source.nodes.length) {
    const edges = source.edges.map((e) => ({ ...moveLine(e, 24, 24, d), id: uid() }))
    if (!edges.length) return
    const diagram = { ...d, edges: [...d.edges, ...edges] }
    if (!validPlotData({ plots: [diagram] })) throw Error('画布无法容纳这些连线。')
    return { diagram, ids: edges.map((e) => e.id) }
  }
  const box = selectionBounds(source.nodes)
  const sheetWidth = canvasWidth(d)
  if (box.w > sheetWidth || box.h > d.height) throw Error('画布空间不足，请先增大画布尺寸。')
  const x = clamp(Math.round(center[0] - box.w / 2), sheetWidth - box.w)
  const y = clamp(Math.round(center[1] - box.h / 2), d.height - box.h)
  const copied = duplicateNodes(
    { ...source, canvasWidth: sheetWidth, height: d.height },
    [...source.nodes, ...source.edges].map((n) => n.id),
    x - box.x,
    y - box.y,
  )
  const nodes = copied.nodes.slice(source.nodes.length)
  const edges = copied.edges.slice(source.edges.length)
  const diagram = { ...d, nodes: [...d.nodes, ...nodes], edges: [...d.edges, ...edges] }
  if (!validPlotData({ plots: [diagram] })) throw Error('画布无法容纳这些元素。')
  return { diagram, ids: copied.selected }
}
