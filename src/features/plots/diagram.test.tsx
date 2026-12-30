import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { currentProject, emptyWorkspace } from '../../shared/model'
import { pack, unpack } from '../backup/archive'
import { summary } from '../backup/backupSummary'
import { validPlotData } from '../backup/plotGuard'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { parseWorkspace } from '../workspace/parse'
import { DiagramSvg, routes } from './DiagramSvg'
import { transformNodes } from './diagramTransforms'
import { plotExample } from './plotFixtures'
import {
  arrangeNodes,
  canvasSizeError,
  duplicateNodes,
  edgeLimit,
  emptyDiagram,
  members,
  moveNodes,
  newEdge,
  newNode,
  nodeLimit,
  penNode,
  removeItems,
  resized,
  type Diagram,
} from './diagram'
import { addPlot, checkPlotLimit, figureBytes } from './model'
import { diagramTemplate, templates, type Template } from './templates'
import { drawDiagram } from './drawing'
import { traceDiagram } from './traceDiagram'
import { extendStroke } from './diagramGestures'
import { DrawingQueue, intermediate } from './drawingPlan'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const render = (diagram: Diagram) => renderToStaticMarkup(<DiagramSvg diagram={diagram} />)

it('附图分批预览复用已绘图元，新增模块插在独立文字下方仍保持绑定和换行', () => {
  const ids: string[] = []
  const input = {
    title: '分批示意图',
    width: 800,
    height: 600,
    drawing: [
      'G region 20 20 500 400 8 112233 ffffff',
      'T @title 200 100 20 112233 b Graph\\nNeural\\nNetwork',
    ].join('\n'),
  }
  const before = drawDiagram(input, new Map(), undefined, ids)
  const title = before.nodes[1]
  expect(title.label).toBe('Graph\nNeural\nNetwork')
  expect(title.h).toBeGreaterThan(70)
  expect(title.w).toBeLessThan(110)
  const target = drawDiagram(
    {
      ...input,
      drawing:
        input.drawing +
        '\nN block 160 200 80 45 5 112233 ffffff 18 112233 r Block\nE title.B block.T 123456 2',
    },
    new Map(),
    undefined,
    ids,
  )
  expect(target.nodes[2]).toEqual(title)
  expect(target.edges[0]).toMatchObject({ from: title.id, to: target.nodes[1].id })
  expect(new DrawingQueue({ target, before, pending: true }, 1).total).toBe(2)
  expect(drawDiagram(input).nodes[1].id).not.toBe(title.id)
})

it('结构化重绘保留层级、标签、图表和端口，跨组移动、复制与备份不丢失连接', () => {
  const input = {
    title: '结构',
    width: 1200,
    height: 650,
    drawing: [
      'G outer 20 20 650 450 5 123456 ffffff',
      'G inner 45 80 580 300 5 123456 -',
      'N a 70 150 140 60 5 000000 ffffee 20 223344 b Multi-Head\\nAttention',
      'P trend line 300 150 100 60 334455 5 10 30 65 80',
      'N b 820 150 80 60 o 123456 ffffff 20 334455 r +',
      'E a.R trend.L 123456 2 240 180',
      'E trend.R b.L 123456 2',
      'T 220 225 18 334455 i x₁',
    ].join('\n'),
  }
  const d = drawDiagram(input)
  const [outer, inner, a, trend, b, t] = d.nodes
  expect(d.canvasWidth).toBe(1200)
  expect(inner.parentId).toBe(outer.id)
  expect([a.parentId, trend.parentId, t.parentId]).toEqual([inner.id, inner.id, inner.id])
  expect(a).toMatchObject({ shape: 'box', label: 'Multi-Head\nAttention', graphic: { ink: '#223344' } })
  expect(b.parentId).toBeUndefined()
  expect(trend.graphic?.samples).toEqual([5, 10, 30, 65, 80])
  expect(d.edges[1]).toMatchObject({ from: trend.id, to: b.id, start: 'right', end: 'left' })
  const moved = transformNodes(d, [outer.id], 'move', 30, 25)
  expect(moved.nodes[2]).toMatchObject({ x: a.x + 30, y: a.y + 25 })
  expect(moved.nodes[4]).toEqual(b)
  expect(moved.edges[0].waypoints).toEqual([[270, 205]])
  expect(routes(moved)[1].start).toEqual({ x: 430, y: 205 })
  expect(routes(moved)[1].end).toEqual(routes(d)[1].end)
  expect(render(moved)).toContain('Multi-Head')
  expect(render(moved)).not.toMatch(/<image|NaN|Infinity|base64/)
  const copied = duplicateNodes(d, [outer.id], 0, 20)
  expect(copied.nodes[7].parentId).toBe(copied.nodes[6].id)
  expect(copied.edges).toHaveLength(3)
  expect(copied.edges[2].from).toBe(copied.nodes[8].id)
  expect(validPlotData({ plots: [{ ...d, ...removeItems(d, [inner.id]) }] })).toBe(true)
  const w = emptyWorkspace()
  currentProject(w).plots = [moved]
  expect(decodeManifest(manifest(w)).projects[0].plots).toEqual([moved])
  const invalid = structuredClone(d)
  invalid.nodes[0].parentId = inner.id
  expect(validPlotData({ plots: [invalid] })).toBe(false)
  for (const line of [
    'E unknown.R b.L 123456 2',
    'E a.X b.L 123456 2',
    'E a.T a.L 123456 2',
    'G inner 10 10 100 50 1 - -',
    'P invalid bars 30 40 80 60 123456 1 101',
  ]) {
    expect(() => drawDiagram({ ...input, drawing: input.drawing + '\n' + line })).toThrow()
  }
})

it('彩色标题中的白字和多色笔迹保留为不同矢量层，并计入绘图容量', () => {
  const width = 260, height = 190
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  function paint(x: number, y: number, w: number, h: number, color: number[]) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) data.set(color, (j * width + i) * 4)
  }
  paint(15, 10, 220, 54, [36, 110, 165])
  paint(38, 22, 3, 28, [255, 255, 255])
  paint(16, 82, 150, 2, [22, 150, 100])
  paint(72, 108, 163, 32, [164, 123, 185])
  const d = traceDiagram({ width, height, data }, '三层')
  const inks = d.nodes.map((n) => n.graphic?.stroke)
  expect(inks).toEqual(expect.arrayContaining(['#246ea5', '#ffffff', '#169664', '#a47bb9']))
  expect(inks.indexOf('#ffffff')).toBeGreaterThan(inks.indexOf('#246ea5'))
  expect(render(d)).not.toMatch(/<image|data:|NaN/)
  expect(figureBytes([d])).toBeGreaterThan(0)
  expect(validPlotData({ plots: [d] })).toBe(true)
})

it('快笔和超长笔迹保留首尾坐标，回放光标沿笔迹移动', () => {
  const stroke = extendStroke([[50, 40]], [51, 40], true)
  expect(stroke).toEqual([[50, 40], [51, 40]])
  let points = stroke
  for (let i = 0; i <= 4096; i++) points = extendStroke(points, [i % 500, i % 2 ? 350 : 300])
  points = extendStroke(points, [30, 60], true)
  expect(points.length).toBeLessThanOrEqual(2048)
  expect(points.at(0)).toEqual([50, 40])
  expect(points.at(-1)).toEqual([30, 60])
  const target = { ...emptyDiagram(), nodes: [penNode(points, 600, 'blue')] }
  const queue = new DrawingQueue({ target }, 1)
  expect(queue.batch[0]).toMatchObject({ from: { x: 50, y: 40 }, to: { x: 30, y: 60 } })
  expect(queue.batch[0].inkPath).toMatch(/^M/)
  expect(intermediate(queue.sheet, queue.batch, 0.6).nodes).toHaveLength(0)
  queue.advance()
  expect(queue.sheet.nodes).toEqual(target.nodes)
})

it('按原图绘制独立色框和空心轮廓，验证导出、备份恢复与无效坐标拒绝', async () => {
  const width = 256, height = 140
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const image = { width, height, data }
  expect(() => traceDiagram(image, '空白')).toThrow('没有识别')
  for (let y = 20; y < 120; y++)
    for (let x = 10; x < 150; x++) {
      const r = Math.hypot(x - 80, y - 70)
      const ink = x < 12 || x >= 148 || y < 22 || y >= 118 || (r > 8 && r < 11)
      data.set(ink ? [0, 0, 0] : [210, 240, 250], (y * width + x) * 4)
    }
  const diagram = traceDiagram(image, '空心圆')
  expect(diagram).toMatchObject({ canvasWidth: width, height })
  const [panel, ring] = diagram.nodes
  expect(panel.graphic).toMatchObject({ kind: 'panel', fill: '#d2f0fa' })
  expect(ring.graphic?.kind).toBe('outline')
  expect(ring.graphic?.contours).toHaveLength(2)
  expect(render(diagram)).toContain('fill-rule="evenodd"')
  expect(render(diagram)).not.toMatch(/<image|data:|NaN/)
  const w = emptyWorkspace()
  addPlot(currentProject(w), diagram)
  const local = parseWorkspace(JSON.stringify(w))
  const { archive } = await unpack(await pack(manifest(local), vi.fn()))
  expect(copies(w, archive).projects[0].plots).toEqual(currentProject(w).plots)
  for (const contours of [[], [[1]], [[[0, 0], [2, 3], [10001, 0]]], 'M 10 20']) {
    const node = { ...ring, graphic: { ...ring.graphic, contours } }
    expect(validPlotData({ plots: [{ ...diagram, nodes: [node] }] })).toBe(false)
  }
})

function grouped() {
  const group = newNode('group', 50, 60)
  const left = newNode('box', 70, 120)
  const right = newNode('ellipse', 290, 120)
  const outside = newNode('box', 370, 120)
  const inner = { ...newEdge(left.id, right.id), route: 'curve' as const, label: '融合' }
  const cross = newEdge(right.id, outside.id)
  return { ...emptyDiagram(), nodes: [group, left, right, outside], edges: [inner, cross] }
}

describe('框架图与动机图', () => {
  it('上下移一层跳过另一类图层，多选顺序不变，到达边界不产生修改', () => {
    const {
      nodes: [frame, a, b, c],
    } = grouped()
    const other = newNode('group', 50, 60)
    const d = { ...emptyDiagram(), nodes: [a, frame, b, other, c] }
    const raised = transformNodes(d, [a.id, b.id], 'forward')
    expect(raised.nodes).toEqual([c, frame, a, other, b])
    expect(transformNodes(raised, [a.id, b.id], 'front')).toBe(raised)
    expect(transformNodes(raised, [a.id, b.id], 'backward').nodes).toEqual(d.nodes)
    expect(transformNodes(d, [frame.id], 'backward')).toBe(d)
    expect(transformNodes(d, [other.id, c.id], 'back').nodes).toEqual([c, other, a, frame, b])
    expect(d.nodes).toEqual([a, frame, b, other, c])
  })

  it.each(Object.keys(templates) as Template[])('模板 %s 是独立可编辑且能直接渲染的画布', (key) => {
    const d = diagramTemplate(key)
    const copy = diagramTemplate(key)
    expect(d.id).not.toBe(copy.id)
    expect(d.nodes.length).toBeGreaterThan(1)
    expect(d.nodes.some((n) => copy.nodes.some((c) => c.id === n.id))).toBe(false)
    expect(validPlotData({ plots: [d, copy] })).toBe(true)
    expect(routes(d)).toHaveLength(d.edges.length)
    for (const sketch of [false, true]) {
      const svg = render({ ...d, sketch })
      expect(svg).toContain(`viewBox="0 0 1000 ${d.height}"`)
      expect(svg).toContain(templates[key])
      expect(svg).toContain('<text')
      expect(svg).not.toMatch(/NaN|Infinity|<foreignObject|<script/)
      expect(render({ ...d, sketch })).toBe(svg)
    }
  })

  it('分组只带动完整包含的元素，碰到画布边界时整体停止', () => {
    const d = grouped()
    const [group, left, right, outside] = d.nodes
    const ids = [group.id, right.id]
    expect(members(d.nodes, ids)).toEqual([group, left, right])
    const moved = moveNodes(d, ids, 2000, -500)
    expect(moved[0]).toMatchObject({ x: 660, y: 0 })
    expect(moved[1]).toMatchObject({ x: 680, y: 60 })
    expect(moved[2]).toMatchObject({ x: 900, y: 60 })
    expect(moved[3]).toBe(outside)
    expect(left.x).toBe(70)
    expect(routes({ ...d, nodes: moved })[0].path).not.toBe(routes(d)[0].path)
  })

  it('复制分组重建内部连线，不复制跨组连线，删除端点同步删除关联边', () => {
    const d = grouped()
    const { nodes, edges, selected } = duplicateNodes(d, [d.nodes[0].id])
    expect(nodes).toHaveLength(7)
    expect(selected).toEqual([nodes[4].id])
    expect(edges).toHaveLength(3)
    expect(edges[2]).toMatchObject({ from: nodes[5].id, to: nodes[6].id, route: 'curve', label: '融合' })
    expect(edges[2].id).not.toBe(d.edges[0].id)
    expect(validPlotData({ plots: [{ ...d, nodes, edges }] })).toBe(true)
    expect(removeItems(d, [d.edges[0].id])).toEqual({ nodes: d.nodes, edges: [d.edges[1]] })
    expect(removeItems(d, [d.nodes[2].id]).edges).toEqual([])
  })

  it('按中心对齐和分布，调整大小不越过边界或缩至不可操作', () => {
    const nodes = [newNode('box', 0, 0), newNode('box', 150, 50), newNode('box', 500, 200)]
    const ids = nodes.map((n) => n.id)
    const d = { ...emptyDiagram(), nodes }
    expect(arrangeNodes(d, ids, 'x', true).map((n) => n.x)).toEqual([0, 250, 500])
    expect(arrangeNodes(d, ids, 'y', false).map((n) => n.y)).toEqual([100, 100, 100])
    expect(resized(nodes[2], 600, 1000, -1000)).toMatchObject({ w: 500, h: 20 })
  })

  it('自定义尺寸会检查形状、自由端点和折点，拖动与缩放使用新边界', () => {
    const node = newNode('box', 1200, 820)
    const edge = {
      ...newEdge('', ''),
      startPoint: [30, 20] as [number, number],
      endPoint: [1450, 650] as [number, number],
      waypoints: [[870, 1055] as [number, number]],
    }
    const d = { ...emptyDiagram(), canvasWidth: 1600, height: 1100, nodes: [node], edges: [edge] }
    expect(canvasSizeError(d, 1449, 1100)).toContain('1450 × 1055')
    expect(canvasSizeError(d, 1450, 1054)).toContain('1450 × 1055')
    expect(canvasSizeError(d, 1450, 1055)).toBeUndefined()
    expect(validPlotData({ plots: [d] })).toBe(true)
    expect(validPlotData({ plots: [{ ...d, height: 1054 }] })).toBe(false)
    expect(validPlotData({ plots: [{ ...d, canvasWidth: 1449 }] })).toBe(false)
    expect(transformNodes(d, [node.id], 'move', 300, 500).nodes[0]).toMatchObject({ x: 1450, y: 1030 })
    expect(transformNodes(d, [node.id], 'resize', 300, 500).nodes[0]).toMatchObject({ w: 400, h: 280 })
    expect(render(d)).toContain('viewBox="0 0 1600 1100"')
  })

  it('笔迹随边框缩放，图像只使用本地数据，文字作为 SVG 文本输出', () => {
    const pen = penNode(
      [
        [980, 580],
        [990, 590],
        [1000, 600],
      ],
      600,
      'ink',
    )
    expect(pen).toMatchObject({
      x: 980,
      y: 580,
      w: 20,
      h: 20,
      points: [
        [0, 0],
        [0.5, 0.5],
        [1, 1],
      ],
    })
    const image = { ...newNode('image', 0, 0), src: png }
    const text = { ...newNode('text', 40, 300), label: '<script>\nA & B' }
    const stroke = resized({ ...pen, x: 100, y: 100 }, 600, 40, 80)
    const d = { ...emptyDiagram(), nodes: [stroke, image, text] }
    expect(validPlotData({ plots: [d] })).toBe(true)
    const svg = render(d)
    expect(svg).toContain('points="0,0 30,50 60,100"')
    expect(svg).toContain(`href="${png}"`)
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).toContain('A &amp; B')
    expect(svg).not.toContain('<script>')
  })
})

describe('绘图保存与恢复', () => {
  it('复制长图名时保留完整字符', () => {
    const p = currentProject(emptyWorkspace())
    const prefix = '图'.repeat(115)
    addPlot(p, emptyDiagram(prefix + '😀'))
    addPlot(p, emptyDiagram(prefix + '😀'))
    expect(p.plots?.[0].name).toBe(prefix + ' (2)')
  })

  it('兼容旧项目，备份可恢复图集、当前图、笔迹、嵌入图片和图形样式', async () => {
    const w = parseWorkspace(JSON.stringify(emptyWorkspace()))
    expect(decodeManifest(manifest(w)).projects[0]).not.toHaveProperty('plots')
    const p = currentProject(w)
    p.view = 'plots'
    p.tabs.push('plots')
    const d = diagramTemplate('encoder')
    d.sketch = true
    d.canvasWidth = 1700
    d.height = 920
    d.nodes.push(
      { ...newNode('image', 400, 100), src: png },
      penNode(
        [
          [100, 100],
          [120, 100],
        ],
        d.height,
        'teal',
      ),
    )
    addPlot(p, plotExample('bar'))
    addPlot(p, d)
    p.history = { back: [{ tab: 'plots', plotId: p.plots![1].id }], forward: [] }
    const local = parseWorkspace(JSON.stringify(w))
    expect(currentProject(local)).toEqual(p)
    const read = vi.fn()
    const { archive } = await unpack(await pack(manifest(local), read))
    expect(read).not.toHaveBeenCalled()
    const restored = copies(w, archive).projects[0]
    expect(restored.id).not.toBe(p.id)
    expect(restored).toMatchObject({ plotId: d.id, history: p.history, view: 'plots' })
    expect(restored.plots).toEqual(p.plots)
    expect(summary(restored, false)).toContain('2 张图')
  })

  it('本机与备份拒绝冲突或缺失标识、无效几何、外部地址和无效连线选项', () => {
    const w = emptyWorkspace()
    const archive = decodeManifest(manifest(w))
    const d = grouped()
    const [node] = d.nodes
    const [edge] = d.edges
    for (const fields of [
      { plotId: 'bad id' },
      { plots: [d, d] },
      ...[
        { height: 20001 },
        { height: 600.4 },
        { canvasWidth: 0 },
        { canvasWidth: 300 },
        { canvasWidth: '1000' },
        { sketch: 'yes' },
        { width: 0 },
        { font: 'url(bad)' },
        { nodes: [...d.nodes, node] },
        { edges: [edge, edge] },
        ...[
          { shape: 'constructor' },
          { color: 'toString' },
          { size: 0 },
          { w: -1 },
          { x: 970 },
          { y: 550 },
          { src: png },
          { shape: 'image' },
          { shape: 'image', src: 'https://example.invalid/test.png' },
          { shape: 'image', src: 'data:image/svg+xml;base64,PHN2Zy8+' },
          { shape: 'image', src: png.slice(0, -4) },
        ].map((change) => ({ nodes: [{ ...node, ...change }, ...d.nodes.slice(1)] })),
        ...[
          { id: node.id },
          { from: edge.to },
          { to: 'absent' },
          { route: 'path' },
          { start: 'constructor' },
          { arrow: 'invalid' },
          { color: 'url(bad)' },
        ].map((change) => ({ edges: [{ ...edge, ...change }] })),
      ].map((change) => ({ plots: [{ ...d, ...change }] })),
    ]) {
      const projects = [{ ...currentProject(w), ...fields }]
      expect(() => parseWorkspace(JSON.stringify({ ...w, projects }))).toThrow('项目数据不完整')
      expect(() => decodeManifest(JSON.stringify({ ...archive, projects }))).toThrow('校验失败')
    }
  })

  it('只有画笔可以保存 2 至 2048 个归一化二维点', () => {
    const pen = penNode(
      [
        [0, 10],
        [10, 20],
      ],
      600,
      'teal',
    )
    const valid = (points: unknown, shape = 'pen') =>
      validPlotData({ plots: [{ ...emptyDiagram(), nodes: [{ ...pen, shape, points }] }] })
    expect(valid(pen.points)).toBe(true)
    expect(valid(Array(2048).fill([1, 0]))).toBe(true)
    expect(valid(pen.points, 'box')).toBe(false)
    for (const points of [
      undefined,
      [],
      [[0, 0]],
      Array(2049).fill([0, 0]),
      [[0, 1], [1]],
      [
        [0, 0],
        [0, 1, 2],
      ],
      [
        [0, 0],
        [1.01, 0],
      ],
      [
        [0, 1],
        [-1, 0],
      ],
      [
        [0, 1],
        [NaN, 0],
      ],
      [
        [0, 0],
        ['0', 1],
      ],
    ])
      expect(valid(points)).toBe(false)
  })

  it('画布与连线数量上限在写入前和恢复时均生效', () => {
    const d = grouped()
    const p = currentProject(emptyWorkspace())
    for (const figure of [
      {
        ...d,
        nodes: Array.from({ length: nodeLimit + 1 }, (_, i) => ({ ...d.nodes[0], id: 'n' + i })),
        edges: [],
      },
      { ...d, edges: Array.from({ length: edgeLimit + 1 }, (_, i) => ({ ...d.edges[0], id: 'e' + i })) },
    ]) {
      expect(() => checkPlotLimit(p, figure)).toThrow()
      expect(validPlotData({ plots: [figure] })).toBe(false)
    }
  })
})

it('科研图元均为静态矢量标记，允许矢量回读，拒绝非法颜色与越界折点', async () => {
  const { drawDiagram, drawingGuide } = await import('./drawing')
  const { symbols } = await import('./diagram')
  const input = {
    title: '符号',
    width: 2000,
    height: 1000,
    drawing: [
      ...symbols.map((s, i) => 'I ' + s + ' ' + (10 + 100 * i) + ' 20 70 100 123abc'),
      'B 80 200 600 450 20 123456 - dash',
      'O 180 290 38 38 123456 ffffff',
      'T 190 310 19 000000 v A & B',
      'DA 445566 2 90 300 120 300 120 400',
    ].join('\n'),
  }
  const diagram = drawDiagram(input)
  expect(symbols.every((s) => drawingGuide.includes(s))).toBe(true)
  expect(validPlotData({ plots: [diagram] })).toBe(true)
  const xml = render(diagram)
  expect(xml).toContain('rotate(-90')
  expect(xml).toContain('A &amp; B')
  expect(xml).not.toMatch(/NaN|Infinity|<image|<script|<foreignObject|currentColor|url\(/)
  for (const drawing of [
    'B 0 0 4000 10 10 - ffffff',
    'L 123456 1 90 90 91 1000 20 1022',
    'I image 0 0 20 80 ffffff',
    'T 30 40 11 222222 i',
    'A 123abc 1 30 40 30 40',
    '<image href="file://secret"/>',
  ])
    expect(() => drawDiagram({ ...input, drawing })).toThrow()
  const edge = diagram.edges[0]
  for (const patch of [{ weight: 0 }, { ink: 'url(x)' }, { waypoints: [[10, 700]] }])
    expect(validPlotData({ plots: [{ ...diagram, edges: [{ ...edge, ...patch }] }] })).toBe(false)
  diagram.nodes[0].graphic!.stroke = 'url(x)'
  expect(validPlotData({ plots: [diagram] })).toBe(false)
})
