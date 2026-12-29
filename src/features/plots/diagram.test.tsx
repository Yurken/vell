import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { currentProject, emptyWorkspace } from '../../shared/model'
import { pack, unpack } from '../backup/archive'
import { summary } from '../backup/backupSummary'
import { validPlotData } from '../backup/plotGuard'
import { copies, decodeManifest, manifest } from '../backup/shared'
import { parseWorkspace } from '../workspace/parse'
import { DiagramSvg, routes } from './DiagramSvg'
import { plotExample } from './plotFixtures'
import {
  arrangeNodes,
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
import { addPlot, checkPlotLimit } from './model'
import { diagramTemplate, templates, type Template } from './templates'

const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const render = (diagram: Diagram) => renderToStaticMarkup(<DiagramSvg diagram={diagram} />)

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
        { height: 900 },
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
