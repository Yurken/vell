import { mindLayouts, mindStyleIds, type Project } from '../../../shared/model'
import { layoutDiagram } from '../../assistant/diagramLayout'
import { visualProposal } from '../../assistant/visualProposal'
import { visualDraft } from '../../assistant/visualDraft'
import { validMindData } from '../../backup/mindMapGuard'
import { validPlotData } from '../../backup/plotGuard'
import { mindSpeed, mindTopics } from '../../mindmap/mindDrawing'
import { appendMindNode } from '../../mindmap/maps'
import { analyse } from '../../plots/science'
import { parsePlotTable, type PlotKind } from '../../plots/data'
import {
  attach,
  detachMissingParents,
  validConnection,
  type Point,
  patchNode,
  patchEdge,
  nodeLimit,
  newEdge,
  newNode,
  canvasWidth,
  maxCanvasSide,
  minCanvasSide,
  tones,
  shapes,
  ports,
  type Diagram,
  type Shape,
} from '../../plots/diagram'
import { drawDiagram, drawingGuide, drawingLimit } from '../../plots/drawing'
import { drawingFields, drawingHelp, drawingSummary, recordDrawing } from '../../plots/drawingSession'
import { overlappingBlocks, type DrawingJob, type DrawingResult } from '../../plots/drawingPlan'
import { transforms, transformNodes, type Transform } from '../../plots/diagramTransforms'
import { addPlot, checkPlotLimit, createPlot, remap, type ResearchFigure } from '../../plots/model'
import { kinds, palettes } from '../../plots/options'
import { positive, string, tool, validate, type Args } from '../access'
import { check, find, type WriteTool } from './fields'

const short = { ...string, maxLength: 100 }
const number = { type: 'integer', minimum: 0 }
const bool = { type: 'boolean' }
const side = { type: 'integer', minimum: minCanvasSide, maximum: maxCanvasSide }
const canvasSize = { canvasWidth: side, height: side }
const paperStyle = {
  width: { type: 'integer', enum: [85, 180] },
  font: { type: 'string', enum: ['sans', 'serif'] },
}
const pointField = { type: 'array', items: number, minItems: 2, maxItems: 2 }
const edgeFields = {
  waypoints: { type: 'array', items: pointField, maxItems: 8 },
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
  const drawing = name.endsWith('_diagram')
  const spec = tool(
    name,
    description + (drawing ? drawingHelp : ''),
    { projectId: string, ...fields, ...(drawing ? drawingFields : {}) },
    ['projectId', ...required],
  )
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
  checkPlotLimit(p, plot)
  check(validPlotData(JSON.parse(JSON.stringify({ plots: [plot] }))), '图形内容、位置或大小无效')
  plot.updated = Math.max(Date.now(), plot.updated + 1)
  if (update) p.plots = p.plots!.map((item) => (item.id === plot.id ? plot : item))
  else {
    const previous = p.plotId ?? p.plots?.[0]?.id
    addPlot(p, plot)
    if (previous) p.plotId = previous
  }
  return plot.kind === 'diagram'
    ? { plotId: plot.id, canvasWidth: canvasWidth(plot), height: plot.height, widthMm: plot.width }
    : { plotId: plot.id }
}

export function saveDrawing(p: Project, job: DrawingJob, result: DrawingResult) {
  const { diagram } = result
  const old = p.plots?.find((plot) => plot.id === diagram.id)
  check(
    !job.replay && diagram.id === job.target.id && JSON.stringify(old) === JSON.stringify(job.before),
    '目标画布已变化，请重新核对。',
  )
  const retained = result.outcome === 'taken_over' && job.before === diagram
  const info = retained
    ? {
        plotId: diagram.id,
        canvasWidth: canvasWidth(diagram),
        height: diagram.height,
        widthMm: diagram.width,
      }
    : save(p, diagram, !!old)
  if (result.cursors || p.view === 'plots') p.plotId = diagram.id
  if (!retained) recordDrawing(p, diagram, job.before)
  return {
    ...info,
    nodeCount: diagram.nodes.length,
    edgeCount: diagram.edges.length,
    sections: diagram.nodes.filter(n => n.section).length,
    textCount: diagram.nodes.filter(n => n.label).length,
    connectedEdges: diagram.edges.filter(e => e.from && e.to).length,
    drawing: drawingSummary(result),
    overlappingBlocks: overlappingBlocks(diagram),
  }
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
    Object.keys(a).some((k) => !['projectId', 'plotId', 'cursors', 'speed'].includes(k)),
    '请指定修改项',
  )
  for (const key of ['name', 'canvasWidth', 'height', 'font', 'width', 'sketch'])
    if (a[key] !== undefined) Object.assign(d, { [key]: a[key] })
  const removed = new Set<string>()
  const edgeIds = d.edges.map((edge) => edge.id)
  const operation = a.transform as Args | undefined
  const selection = operation ? (operation.nodes as number[]).map((i) => idx(i).id) : []
  for (const change of (a.changes ?? []) as Args[]) {
    if (change.edge || change.from || change.to || change.startPoint || change.endPoint) {
      check(
        Object.keys(change).every((k) =>
          [
            'edge',
            'from',
            'to',
            'startPoint',
            'endPoint',
            'label',
            'color',
            'dashed',
            'remove',
            ...Object.keys(edgeFields),
          ].includes(k),
        ),
        '连线参数无效',
      )
      check(
        !(change.from && change.startPoint) && !(change.to && change.endPoint),
        '端点只能绑定模块或指定坐标',
      )
      const from = change.from ? idx(change.from).id : ''
      const to = change.to ? idx(change.to).id : ''
      const found = change.edge
        ? d.edges.find((e) => e.id === edgeIds[Number(change.edge) - 1])
        : from && to
          ? d.edges.find((e) => e.from === from && e.to === to)
          : undefined
      if (change.edge) check(found, '连线序号无效')
      if (change.remove) {
        check(found, '找不到要移除的连线')
        d.edges = d.edges.filter((e) => e !== found)
        continue
      }
      let edge = patchEdge(found ?? newEdge(from, to), {
        ...(change.color ? { color: change.color as Diagram['edges'][number]['color'] } : {}),
        ...(change.route ? { route: change.route as Diagram['edges'][number]['route'] } : {}),
      })
      if (change.startPoint) edge = attach(edge, 'start', { point: change.startPoint as Point })
      else if (from && edge.from !== from) edge = attach(edge, 'start', { node: from })
      if (change.endPoint) edge = attach(edge, 'end', { point: change.endPoint as Point })
      else if (to && edge.to !== to) edge = attach(edge, 'end', { node: to })
      check(
        (edge.from || edge.startPoint) && (edge.to || edge.endPoint) && validConnection(edge),
        '请指定两个不同的端点',
      )
      for (const key of Object.keys(edgeFields))
        if (change[key] !== undefined) Object.assign(edge, { [key]: change[key] })
      check(!edge.waypoints?.length || edge.route === 'straight', '自定义折点需使用直线路径。')
      if (change.label !== undefined) {
        check(String(change.label).length <= 80, '连线标注最多 80 个字符')
        edge.label = String(change.label).replaceAll(/\r?\n/g, ' ')
      }
      if (change.dashed !== undefined) edge.dashed = Boolean(change.dashed)
      if (found) d.edges[d.edges.indexOf(found)] = edge
      else d.edges.push(edge)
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
      const patch = Object.fromEntries(
        ['x', 'y', 'w', 'h', 'label', 'dashed', 'color', 'bold', 'size', 'shape']
          .filter((k) => change[k] !== undefined)
          .map((k) => [k, change[k]]),
      )
      d.nodes[d.nodes.indexOf(n)] = patchNode(n, patch)
    }
  }
  // Keep the original numbering throughout the batch.
  if (removed.size) {
    d.nodes = d.nodes.filter((n) => !removed.has(n.id))
    d.edges = d.edges.filter((e) => !removed.has(e.from) && !removed.has(e.to))
  }
  d.nodes = detachMissingParents(d.nodes)
  if (operation) {
    const op = operation.action as Transform
    check(
      !selection.some((id) => removed.has(id)) && new Set(selection).size === selection.length,
      '操作对象已移除或重复',
    )
    if (op === 'group') check(selection.length > 1, '组合需要至少两个模块')
    const offset = op === 'duplicate' ? 24 : 0
    const result = transformNodes(
      d,
      selection,
      op,
      Number(operation.dx ?? offset),
      Number(operation.dy ?? offset),
    )
    return save(p, result, true)
  }
  return save(p, d, true)
}

export function diagramInfo(d: Diagram, offset = 0) {
  const count = d.nodes.length + d.edges.length
  const end = Math.min(offset + 72, count)
  const groups = [...new Set(d.nodes.map((n) => n.groupId).filter(Boolean))]
  const index = new Map(d.nodes.map((n, i) => [n.id, i + 1]))
  return {
    width: canvasWidth(d),
    height: d.height,
    sketch: d.sketch,
    font: d.font,
    widthMm: d.width,
    nodeCount: d.nodes.length,
    edgeCount: d.edges.length,
    nextItemOffset: end < count ? end : undefined,
    nodes: d.nodes
      .map(({ label, x, y, w, h, shape, color, size, bold, dashed }, i) => ({
        node: i + 1,
        section: d.nodes[i].section,
        parent: index.get(d.nodes[i].parentId ?? ''),
        graphic: d.nodes[i].graphic?.kind === 'outline'
          ? { kind: 'outline', stroke: d.nodes[i].graphic?.stroke }
          : d.nodes[i].graphic,
        group: d.nodes[i].groupId ? groups.indexOf(d.nodes[i].groupId) + 1 : undefined,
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
      }))
      .slice(offset, end),
    edges: d.edges
      .map(({ from, to, label, dashed, color, route, arrow, start, end, startPoint, endPoint }, i) => ({
        edge: i + 1,
        ink: d.edges[i].ink,
        weight: d.edges[i].weight,
        waypoints: d.edges[i].waypoints,
        startPoint,
        endPoint,
        from: index.get(from),
        to: index.get(to),
        label,
        dashed,
        color,
        route,
        arrow,
        start,
        end,
      }))
      .slice(Math.max(0, offset - d.nodes.length), Math.max(0, end - d.nodes.length)),
  }
}

export const visualWriters = [
  visual(
    'draw_diagram',
    '根据参考图或坐标绘制可编辑科研示意图。width 和 height 为参考图宽高，按比例转换为画布坐标。按 drawing 的格式分行提供图元，新建独立画布。',
    {
      title: short,
      width: side,
      height: { ...side, minimum: 30 },
      drawing: { ...string, maxLength: drawingLimit, description: drawingGuide },
    },
    ['title', 'width', 'height', 'drawing'],
    (p, a) => {
      const d = drawDiagram(a)
      return { ...save(p, d), nodeCount: d.nodes.length, edgeCount: d.edges.length }
    },
  ),
  visual(
    'create_diagram',
    '新建可编辑的流程或框架图，模块编号从 1 开始。可用 canvasWidth 和 height 指定画布宽高。',
    {
      title: short,
      ...canvasSize,
      nodes: list({ ...short, maxLength: 32 }, 12, 2),
      edges: list(
        row({ from: positive, to: positive, label: { type: 'string', maxLength: 12 } }, ['from', 'to']),
        20,
      ),
    },
    ['title', 'nodes', 'edges'],
    (p, { title, nodes, edges, canvasWidth, height }) => {
      const v = visualProposal('propose_diagram', { title, nodes, edges })
      check(v?.kind === 'diagram' && 'nodes' in v.input, '模块或连线无效')
      const d = layoutDiagram(v.input, {
        canvasWidth: canvasWidth === undefined ? undefined : Number(canvasWidth),
        height: height === undefined ? undefined : Number(height),
      })
      return save(p, d)
    },
  ),
  visual(
    'create_mindmap',
    '新建可编辑思维导图。title 是中心主题，parent=0 指中心，其他为前序项的序号，从 1 开始。外部客户端可传 speed 经本机确认后用一个光标绘制。',
    { title: short, nodes: mindTopics, speed: mindSpeed },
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
    '修改已有画布。canvasWidth、height 设置画布宽高，保留原坐标，不可裁掉内容。width 仅设置印刷图宽（毫米）。changes 每项用 node 更新模块，省略 node 时提供 label、x、y 新增。连线用 from/to 绑定模块或用 startPoint/endPoint 指定 [x,y]，用 edge 序号改接或编辑标注，straight 可用 waypoints 指定最多 8 个折点。remove 删除。transform 按模块序号组合、复制、移动、缩放、对齐或调整图层，dx/dy 为增量。序号从 1 开始。',
    {
      plotId: string,
      name: short,
      ...paperStyle,
      sketch: bool,
      ...canvasSize,
      transform: row(
        {
          action: choice(transforms),
          nodes: list(positive, nodeLimit),
          dx: { type: 'integer', minimum: -maxCanvasSide, maximum: maxCanvasSide },
          dy: { type: 'integer', minimum: -maxCanvasSide, maximum: maxCanvasSide },
        },
        ['action', 'nodes'],
      ),
      changes: list(
        row(
          {
            node: positive,
            from: positive,
            to: positive,
            edge: positive,
            startPoint: pointField,
            endPoint: pointField,
            ...edgeFields,
            shape: choice(Object.keys(shapes).filter((k) => !['pen', 'image'].includes(k))),
            bold: bool,
            size: { type: 'number', minimum: 1, maximum: 64 },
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
    '修订已有导图。序号从 1 开始，根节点为 1。指定 node 修改主题、父节点或备注，省略 node 且提供 parent、topic 新增子节点。可调整风格和布局。外部客户端可传 speed 经本机确认后演示修改。',
    {
      mindMapId: string,
      speed: mindSpeed,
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
