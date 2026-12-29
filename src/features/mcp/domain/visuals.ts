import { mindLayouts, mindStyleIds, type Project } from '../../../shared/model'
import { visualProposal } from '../../assistant/visualProposal'
import { visualDraft } from '../../assistant/visualDraft'
import { validMindData } from '../../backup/mindMapGuard'
import { validPlotData } from '../../backup/plotGuard'
import { appendMindNode } from '../../mindmap/maps'
import { analyse } from '../../plots/science'
import { parsePlotTable, type PlotKind } from '../../plots/data'
import {
  newEdge,
  newNode,
  sheetWidth,
  tones,
  shapes,
  ports,
  type Diagram,
  type Shape,
} from '../../plots/diagram'
import { addPlot, checkPlotLimit, createPlot, remap, type ResearchFigure } from '../../plots/model'
import { kinds, palettes } from '../../plots/options'
import { positive, string, tool, validate, type Args } from '../access'
import { check, find, type WriteTool } from './fields'

const short = { ...string, maxLength: 100 }
const number = { type: 'integer', minimum: 0 }
const bool = { type: 'boolean' }
const paperStyle = {
  width: { type: 'integer', enum: [85, 180] },
  font: { type: 'string', enum: ['sans', 'serif'] },
}
const edgeFields = {
  start: choice(Object.keys(ports)),
  end: choice(Object.keys(ports)),
  route: choice(['straight', 'elbow', 'curve']),
  arrow: choice(['end', 'both', 'none']),
}

function choice(values: readonly string[]) {
  return { type: 'string', enum: values }
}
const list = (items: Args, maxItems: number, minItems = 1) => ({ type: 'array', items, minItems, maxItems })
const row = (properties: Args, required: string[]) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

function visual(
  name: string,
  description: string,
  fields: Args,
  required: string[],
  run: (p: Project, a: Args) => Args,
): WriteTool {
  const spec = tool(name, description, { projectId: string, ...fields }, ['projectId', ...required])
  return {
    ...spec,
    apply(w, a) {
      validate(spec.inputSchema, a)
      const p = find(w.projects, String(a.projectId), '项目')
      return run(p, a)
    },
  }
}

function save(p: Project, plot: ResearchFigure, update = false) {
  check(validPlotData(JSON.parse(JSON.stringify({ plots: [plot] }))), '图形内容、位置或大小无效')
  checkPlotLimit(p, plot)
  plot.updated = Math.max(Date.now(), plot.updated + 1)
  if (update) p.plots = p.plots!.map((item) => (item.id === plot.id ? plot : item))
  else {
    const previous = p.plotId ?? p.plots?.[0]?.id
    addPlot(p, plot)
    if (previous) p.plotId = previous
  }
  return { plotId: plot.id }
}

function editDiagram(p: Project, a: Args) {
  const d = structuredClone(find(p.plots, String(a.plotId), '绘图'))
  check(d.kind === 'diagram', '请选择示意图')
  const idx = (value: unknown) => {
    const n = d.nodes[Number(value) - 1]
    check(n, '模块序号无效')
    return n
  }
  check(
    Object.keys(a).some((k) => k !== 'projectId' && k !== 'plotId'),
    '请指定修改项',
  )
  for (const key of ['name', 'height', 'font', 'width', 'sketch'])
    if (a[key] !== undefined) Object.assign(d, { [key]: a[key] })
  const removed = new Set<string>()
  for (const change of (a.changes ?? []) as Args[]) {
    if (change.from || change.to) {
      check(
        Object.keys(change).every((k) =>
          ['from', 'to', 'label', 'color', 'dashed', 'remove', ...Object.keys(edgeFields)].includes(k),
        ),
        '连线参数无效',
      )
      const from = idx(change.from).id,
        to = idx(change.to).id
      check(from !== to, '不能连接模块自身')
      const found = d.edges.find((e) => e.from === from && e.to === to)
      if (change.remove) {
        check(found, '找不到要移除的连线')
        d.edges = d.edges.filter((e) => e !== found)
        continue
      }
      const edge = found ?? newEdge(from, to)
      for (const key of Object.keys(edgeFields))
        if (change[key] !== undefined) Object.assign(edge, { [key]: change[key] })
      if (change.label !== undefined) edge.label = String(change.label)
      if (change.color) edge.color = change.color as typeof edge.color
      if (change.dashed !== undefined) edge.dashed = Boolean(change.dashed)
      if (!found) d.edges.push(edge)
    } else {
      check(!Object.keys(change).some((k) => Object.hasOwn(edgeFields, k)), '连线参数需指定 from 和 to')
      if (change.remove) {
        check(change.node && Object.keys(change).length === 2, '移除模块请只指定 node 和 remove')
        removed.add(idx(change.node).id)
        continue
      }
      const n = change.node ? idx(change.node) : newNode((change.shape ?? 'box') as Shape, 0, 0)
      check(!change.node || Object.keys(change).length > 1, '请指定模块修改项')
      if (!change.node) {
        check(change.label && change.x !== undefined && change.y !== undefined, '新增模块需 label、x、y')
        d.nodes.push(n)
      }
      for (const key of ['x', 'y', 'w', 'h', 'label', 'dashed', 'color', 'bold', 'size', 'shape'] as const)
        if (change[key] !== undefined) Object.assign(n, { [key]: change[key] })
    }
  }
  // Keep the original numbering throughout the batch.
  if (removed.size) {
    d.nodes = d.nodes.filter((n) => !removed.has(n.id))
    d.edges = d.edges.filter((e) => !removed.has(e.from) && !removed.has(e.to))
  }
  return save(p, d, true)
}

export function diagramInfo(d: Diagram) {
  const index = new Map(d.nodes.map((n, i) => [n.id, i + 1]))
  return {
    width: sheetWidth,
    height: d.height,
    sketch: d.sketch,
    font: d.font,
    widthMm: d.width,
    nodes: d.nodes.map(({ label, x, y, w, h, shape, color, size, bold, dashed }, i) => ({
      node: i + 1,
      label,
      x,
      y,
      w,
      h,
      shape,
      color,
      size,
      bold,
      dashed,
    })),
    edges: d.edges.map(({ from, to, label, dashed, color, route, arrow, start, end }) => ({
      from: index.get(from),
      to: index.get(to),
      label,
      dashed,
      color,
      route,
      arrow,
      start,
      end,
    })),
  }
}

export const visualWriters = [
  visual(
    'create_diagram',
    '新建可编辑的流程或框架图，模块编号从 1 开始。',
    {
      title: short,
      nodes: list({ ...short, maxLength: 32 }, 12, 2),
      edges: list(
        row({ from: positive, to: positive, label: { type: 'string', maxLength: 12 } }, ['from', 'to']),
        20,
      ),
    },
    ['title', 'nodes', 'edges'],
    (p, { title, nodes, edges }) => {
      const v = visualProposal('propose_diagram', { title, nodes, edges })
      check(v, '模块或连线无效')
      const d = visualDraft(v)
      check('kind' in d, '无效的示意图')
      return save(p, d)
    },
  ),
  visual(
    'create_mindmap',
    '新建可编辑思维导图。title 是中心主题，parent=0 指中心，其他为前序项的序号，从 1 开始。',
    { title: short, nodes: list(row({ topic: short, parent: number }, ['topic', 'parent']), 64) },
    ['title', 'nodes'],
    (p, { title, nodes }) => {
      const v = visualProposal('propose_mindmap', { title, nodes })
      check(v, '导图层级无效')
      const map = visualDraft(v)
      check(!('kind' in map), '无效的导图')
      const previous = p.mindMapId ?? p.mindMaps?.[0]?.id
      ;(p.mindMaps ??= []).unshift(map)
      p.mindMapId = previous ?? map.id
      return { mindMapId: map.id }
    },
  ),
  visual(
    'edit_diagram',
    '修改已有画布。changes 每项用 node 更新模块，省略 node 时提供 label、x、y 新增。用 from、to 新增或改连线，remove 删除连线或指定模块及其连线。序号从 1 开始，批量修改中保持不变。',
    {
      plotId: string,
      name: short,
      ...paperStyle,
      sketch: bool,
      height: { type: 'integer', minimum: 300, maximum: 800 },
      changes: list(
        row(
          {
            node: positive,
            from: positive,
            to: positive,
            ...edgeFields,
            shape: choice(Object.keys(shapes).filter((k) => !['pen', 'image'].includes(k))),
            bold: bool,
            size: { type: 'integer', minimum: 10, maximum: 64 },
            x: number,
            y: number,
            w: positive,
            h: positive,
            label: { type: 'string', maxLength: 500 },
            color: choice(Object.keys(tones)),
            dashed: { type: 'boolean' },
            remove: { type: 'boolean' },
          },
          [],
        ),
        100,
      ),
    },
    ['plotId'],
    editDiagram,
  ),
  visual(
    'edit_mindmap',
    '修订已有导图。序号从 1 开始，根节点为 1。指定 node 修改主题、父节点或备注，省略 node 且提供 parent、topic 新增子节点。可调整风格和布局。',
    {
      mindMapId: string,
      style: choice(mindStyleIds),
      layout: choice(mindLayouts),
      changes: list(
        row(
          {
            node: positive,
            parent: positive,
            topic: { ...string, maxLength: 500 },
            note: { type: 'string', maxLength: 4000 },
            expanded: { type: 'boolean' },
          },
          [],
        ),
        100,
      ),
    },
    ['mindMapId'],
    (p, a) => {
      const original = find(p.mindMaps, String(a.mindMapId), '思维导图')
      const map = structuredClone(original)
      check(a.style || a.layout || a.changes, '请指定修改项')
      if (a.style) map.style = a.style as typeof map.style
      if (a.layout) map.layout = a.layout as typeof map.layout
      for (const change of (a.changes ?? []) as Args[]) {
        const parent = map.nodes[Number(change.parent) - 1]
        if (change.parent) check(parent, '父节点不存在')
        const topic = String(change.topic ?? '').trim()
        if (change.topic !== undefined) check(topic, '主题不能为空')
        check(change.node || (parent && topic), '新增节点需指定父节点和主题')
        const node = change.node
          ? map.nodes[Number(change.node) - 1]
          : appendMindNode(map, parent.id, { topic })
        check(node, '导图节点不存在')
        if (topic) node.topic = topic
        if (parent) {
          check(node !== map.nodes[0], '根节点不能移动')
          node.parentId = parent.id
          delete parent.expanded
          // Validate each move before calling appendMindNode, which walks the ancestors.
          check(
            validMindData(JSON.parse(JSON.stringify({ mindMaps: [map] }))),
            '不能把节点移动到自己的分支内',
          )
        }
        if (change.note !== undefined) node.content = { ...node.content, note: String(change.note) }
        if (change.expanded !== undefined) node.expanded = Boolean(change.expanded)
      }
      check(validMindData(JSON.parse(JSON.stringify({ mindMaps: [map] }))), '导图内容无效')
      Object.assign(original, map, { updated: Math.max(Date.now(), map.updated + 1) })
      return { mindMapId: map.id, nodes: map.nodes.length }
    },
  ),
  visual(
    'save_plot',
    '用带表头的 CSV 或 TSV 建数据图，传 plotId 修改已有数据图。指定 x、ys 可选列。不得虚构数据。',
    {
      plotId: string,
      name: short,
      table: { ...string, maxLength: 250000 },
      kind: choice(Object.keys(kinds)),
      x: short,
      ys: list(short, 6),
      error: short,
      title: short,
      xLabel: short,
      yLabel: short,
      palette: choice(Object.keys(palettes)),
      ...paperStyle,
      ratio: choice(['4:3', '3:2', '16:9']),
      grid: bool,
      legend: bool,
      markers: bool,
      fit: bool,
      logX: bool,
      logY: bool,
      bins: { ...number, maximum: 100 },
    },
    [],
    (p, a) => {
      const old = a.plotId ? find(p.plots, String(a.plotId), '数据图') : undefined
      check(old?.kind !== 'diagram', '请选择数据图')
      check(old || (a.table && a.name), '新建数据图需提供 name、table')
      const data = String(a.table ?? old?.text)
      const table = parsePlotTable(data)
      const plot = createPlot(String(a.name ?? old?.name), data, !a.table && old ? old.source : 'Vell', old)
      if (a.kind) Object.assign(plot, remap(table, a.kind as PlotKind, plot))
      for (const key of [
        'name',
        'x',
        'ys',
        'error',
        'title',
        'xLabel',
        'yLabel',
        'palette',
        'width',
        'font',
        'ratio',
        'grid',
        'legend',
        'markers',
        'fit',
        'logX',
        'logY',
        'bins',
      ])
        if (a[key] !== undefined) Object.assign(plot, { [key]: a[key] })
      analyse(plot, table)
      return save(p, plot, !!old)
    },
  ),
]
