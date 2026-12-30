import {
  clamp,
  edgeLimit,
  emptyDiagram,
  newEdge,
  newNode,
  nodeLimit,
  sheetWidth as defaultWidth,
  minCanvasSide,
  maxCanvasSide,
  symbols,
  validConnection,
  type Diagram,
  type DiagramNode,
  type Port,
  type Graphic,
  type Point,
} from './diagram'

export const drawingLimit = 48000
export { default as drawingGuide } from './drawingGuide.txt?raw'
export type DrawingInput = { title: string; width: number; height: number; drawing: string }

// Use approximate Times advances for the selection bounds. The exported text remains editable.
export function textWidth(label: string, size: number, bold: boolean) {
  let units = 0
  for (const c of label) {
    if (c === '\u2003') units += 1
    else if (/[ilI.,'!:;| ]/.test(c)) units += 0.28
    else if (/[ftjr()]/.test(c)) units += 0.34
    else if (/[mwMW]/.test(c)) units += 0.84
    else if (/[∈⊙⊗]/.test(c)) units += 0.86
    else if (/[A-Z]/.test(c)) units += 0.67
    else if (/[\u2e80-\u9fff]/.test(c)) units += 1
    else units += 0.49
  }
  return size * units * (bold ? 1.06 : 1)
}

export type DrawingNames = Map<string, string>

const sides: Record<string, Port> = { L: 'left', R: 'right', T: 'top', B: 'bottom' }

// Only the editor issues IDs. Model names live for one drawing request, so
// they can never refer to a node on another canvas or an unrelated request.
export function drawDiagram(
  input: unknown,
  names: DrawingNames = new Map(),
  previous?: Diagram,
  lineIds?: string[],
) {
  if (!input || typeof input !== 'object') throw Error('请选择 Vell 绘图文件。')
  const { title, width, height, drawing } = input as Record<string, unknown>
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 100 ||
    typeof drawing !== 'string' ||
    !drawing.trim() ||
    drawing.length > drawingLimit
  )
    throw Error('请提供画布标题和有效的绘图指令。')
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < minCanvasSide ||
    width > maxCanvasSide ||
    height < 30 ||
    height > maxCanvasSide ||
    width * minCanvasSide > height * maxCanvasSide
  )
    throw Error('参考图宽度应为 100 到 20000 像素，高度为 30 到 20000 像素，长边最多为短边的 200 倍。')
  const inputWidth = width
  const nativeSize = height >= minCanvasSide && /^\s*(?:G|N|P)\s/m.test(drawing)
  const scale = clamp(
    previous ? (previous.canvasWidth ?? defaultWidth) / width : nativeSize ? 1 : defaultWidth / width,
    maxCanvasSide / Math.max(width, height),
    minCanvasSide / Math.min(width, height),
  )
  const sheetWidth = Math.round(width * scale)
  const d = emptyDiagram(title.trim())
  d.canvasWidth = sheetWidth
  d.height = Math.round(height * scale)
  d.font = 'serif'
  const text: DiagramNode[] = []
  for (const [index, raw] of drawing.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line) continue
    const [op, ...args] = line.split(/[ \t]+/)
    function check(ok: unknown, why = '指令格式错误'): asserts ok {
      if (!ok) throw Error('第 ' + (index + 1) + ' 行' + why)
    }
    function color(value: string, transparent = false) {
      if (transparent && value === '-') return 'none'
      check(/^#?[a-f\d]{6}$/i.test(value), '颜色无效')
      return '#' + value.replace(/^#/, '')
    }
    function length(token: string, limit = inputWidth) {
      const n = Number(token)
      check(/^\d+(?:\.\d+)?$/.test(token) && n >= 0 && n <= limit, '尺寸或坐标超出画布')
      return Math.min(limit === height ? d.height : sheetWidth, n * scale)
    }
    const point = (i: number): Point => [length(args[i]), length(args[i + 1], height)]
    const named = ['N', 'G', 'P'].includes(op)
    const shapeCommand = named || ['B', 'O', 'I'].includes(op)
    const ref = named
      ? args.shift()
      : ['T', 'O', 'I', 'B'].includes(op) && args[0]?.startsWith('@')
        ? args.shift()!.slice(1)
        : undefined
    if (named || ref !== undefined)
      check(ref && /^[A-Za-z0-9_-]{1,48}$/.test(ref) && !names.has(ref), '名称无效或重复')
    if (op === 'E') {
      check(args.length >= 4 && args.length <= 20 && args.length % 2 === 0)
      const endpoint = (value: string) => {
        const [name, side, ...extra] = value.split('.')
        const id = names.get(name)
        check(id && !extra.length && (!side || Object.hasOwn(sides, side)), '连线所指的组件或端口不存在')
        return { id, port: side ? sides[side] : ('auto' as const) }
      }
      const start = endpoint(args[0]),
        end = endpoint(args[1])
      const edge = newEdge(start.id, end.id)
      edge.start = start.port
      edge.end = end.port
      edge.ink = color(args[2])
      edge.weight = length(args[3])
      if (args.length > 4)
        edge.waypoints = Array.from({ length: (args.length - 4) / 2 }, (_, i) => point(i * 2 + 4))
      check(edge.weight >= 0.1 && edge.weight <= 20 && validConnection(edge), '线宽或端点无效')
      d.edges.push(edge)
    } else if (op === 'T') {
      const [cx, cy] = point(0)
      const size = length(args[2])
      const style = args[4] as Graphic['style']
      const label = args.slice(5).join(' ').replaceAll('\\n', '\n')
      check(
        style &&
          ['r', 'i', 'b', 'v'].includes(style) &&
          label &&
          label.length <= 500 &&
          size >= 1 &&
          size <= 64,
        '文字或字号无效',
      )
      const bold = style === 'b'
      const lines = label.split('\n')
      const advance = Math.max(2, ...lines.map((line) => textWidth(line, size, bold) + size * 0.42))
      const across = size * 1.32 * lines.length
      const w = Math.min(sheetWidth, style === 'v' ? across : advance)
      const h = Math.min(d.height, style === 'v' ? advance : across)
      text.push({
        ...newNode('text', clamp(cx - w / 2, sheetWidth - w), clamp(cy - h / 2, d.height - h)),
        w,
        h,
        size,
        label,
        bold,
        graphic: { kind: 'type', style, stroke: color(args[3]), fill: 'none' },
      })
    } else if (shapeCommand) {
      const icon = op === 'I'
      const plot = op === 'P'
      const module = op === 'N'
      const panel = op === 'B' || op === 'G'
      const chart = plot && args.shift()
      if (plot) check(chart === 'bars' || chart === 'line', '图表类型无效')
      const kind = icon
        ? (args.shift() as (typeof symbols)[number])
        : plot
          ? chart === 'bars'
            ? 'barsPlot'
            : 'linePlot'
          : module
            ? args[4] === 'o'
              ? 'oval'
              : 'module'
            : panel
              ? 'panel'
              : 'oval'
      if (icon)
        check(
          symbols.some((s) => s === kind),
          '图标名称无效',
        )
      const dashed = !module && !plot && !icon && args.at(-1) === 'dash'
      if (dashed) args.pop()
      check(
        plot
          ? args.length >= 7 && args.length <= 69
          : module
            ? args.length >= 11
            : args.length === (icon ? 5 : panel ? 7 : 6),
      )
      const [x, y] = point(0)
      const w = Math.min(length(args[2]), sheetWidth - x)
      const h = Math.min(length(args[3], height), d.height - y)
      check(
        w >= 1 &&
          h >= 1 &&
          Number(args[0]) + Number(args[2]) <= width &&
          Number(args[1]) + Number(args[3]) <= height,
        '图形越界或尺寸过小',
      )
      const graphic: Graphic = {
        kind,
        stroke: color(args[panel || module ? 5 : 4], !icon && !plot),
        fill: icon || plot ? 'none' : color(args[panel || module ? 6 : 5], true),
      }
      if (panel || kind === 'module') graphic.radius = length(args[4])
      const shape = icon || plot ? 'stack' : panel ? 'group' : kind === 'module' ? 'box' : 'ellipse'
      const node = { ...newNode(shape, x, y), w, h, dashed, graphic, label: '', bold: false, size: 10 }
      if (op === 'G') node.section = ref
      if (module) {
        node.size = length(args[7])
        graphic.ink = color(args[8])
        graphic.style = args[9] as Graphic['style']
        node.bold = graphic.style === 'b'
        node.label = args.slice(10).join(' ').replaceAll('\\n', '\n')
        check(
          ['r', 'b', 'i'].includes(args[9]) && node.label.length <= 500 && node.size >= 1 && node.size <= 64,
          '模块文字或字号无效',
        )
      }
      if (plot)
        graphic.samples = args.slice(5).map((s) => {
          check(/^\d+(?:\.\d+)?$/.test(s) && Number(s) <= 100, '图表高度须为 0 到 100')
          return Number(s)
        })
      d.nodes.push(node)
    } else {
      check(
        ['L', 'A', 'D', 'DA'].includes(op) && args.length >= 6 && args.length <= 22 && args.length % 2 === 0,
      )
      const points = Array.from({ length: (args.length - 2) / 2 }, (_, i) => point(2 + i * 2))
      const e = newEdge('', '')
      e.startPoint = points[0]
      e.endPoint = points.at(-1)!
      if (points.length > 2) e.waypoints = points.slice(1, -1)
      e.weight = length(args[1])
      e.ink = color(args[0])
      e.dashed = op.startsWith('D')
      e.arrow = op.endsWith('A') ? 'end' : 'none'
      check(e.weight >= 0.1 && e.weight <= 20 && validConnection(e), '线宽或端点无效')
      d.edges.push(e)
    }
    // A proposal re-sends all validated lines with each batch. Keep the IDs of
    // the original lines even when new shapes are inserted below the text layer.
    const layer = op === 'T' ? text : shapeCommand ? d.nodes : d.edges
    const item = layer.at(-1)!
    if (lineIds) item.id = lineIds[index] ??= item.id
    if (ref) names.set(ref, item.id)
    check(d.nodes.length + text.length <= nodeLimit && d.edges.length <= edgeLimit, '超出画布容量')
  }
  // Tight labels can be wider in another system font. Only constrain text
  // that already nearly fits its frame; never move headings across regions.
  for (const n of text) {
    if (n.graphic?.style === 'v') continue
    for (const frame of d.nodes) {
      if (frame.shape !== 'group' || n.y < frame.y || n.y + n.h > frame.y + frame.h) continue
      const cx = n.x + n.w / 2
      const inside = 2 * Math.min(cx - frame.x, frame.x + frame.w - cx) - n.size * 0.45
      if (inside >= n.w * 0.72 && inside < n.w) {
        n.x = cx - inside / 2
        n.w = inside
      }
    }
  }
  d.nodes.push(...text)
  // Resolve the innermost section once. Relationships survive moves, including
  // a child dragged outside its original bounds. Loose labels allow side bearings.
  const frames = [...(previous?.nodes ?? []), ...d.nodes]
    .filter((n) => n.section)
    .sort((a, b) => a.w * a.h - b.w * b.h)
  for (const n of d.nodes) {
    const frame = frames.find((f) => {
      if (f.w * f.h <= n.w * n.h) return false
      const pad = n.shape === 'text' ? n.size * 0.6 : 0.5
      return (
        n.x >= f.x - pad && n.y >= f.y - pad && n.x + n.w <= f.x + f.w + pad && n.y + n.h <= f.y + f.h + pad
      )
    })
    if (frame) n.parentId = frame.id
  }
  return d
}
