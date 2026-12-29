// @vitest-environment jsdom
import { webcrypto } from 'node:crypto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { downloadText } from '../../shared/files'
import { createProject, currentDraft, newBlock, newDraft } from '../../shared/model'
import { pngSize, pngWithDensity } from '../attachments/images'
import { decodeManifest, manifest } from '../backup/shared'
import { downloadPackage } from '../tools/packages'
import { database } from '../workspace/storage'
import { blockFigure } from '../writing/figures'
import { undo } from '../writing/insert'
import { DiagramSvg } from './DiagramSvg'
import { plotExample } from './plotFixtures'
import { Figure } from './Figure'
import { parsePlotTable } from './data'
import { newNode } from './diagram'
import { exportPlot, insertPlot } from './output'
import { analyse } from './science'
import { diagramTemplate } from './templates'

vi.mock('../../shared/files', () => ({ downloadText: vi.fn() }))
vi.mock('../tools/packages', () => ({ downloadPackage: vi.fn() }))

const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAEklEQVR4nGM08UhmgAEmBiQAABUHAONmK6DvAAAAAElFTkSuQmCC',
  ),
  (c) => c.charCodeAt(0),
)

function figure() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 600 400')
  svg.innerHTML = '<g fill="#0a579b"><path d="M0 0L2 4"/><text transform="rotate(-90)"/></g>'
  svg.querySelector('text')!.textContent = 'A & B <script>Δ</script>'
  return svg
}

function renderer() {
  vi.stubGlobal('crypto', webcrypto)
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL: vi.fn() })
  vi.stubGlobal(
    'Image',
    class {
      async decode() {}
    },
  )
  const drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage,
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
    done(Object.assign(new Blob(), { arrayBuffer: async () => png.buffer })),
  )
  return drawImage
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('导出毫米尺寸的独立 SVG，只携带图形、纯色和转义后的文字', async () => {
  const svg = figure()
  svg.setAttribute('width', '100%')
  svg.setAttribute('onload', 'bad()')
  svg.setAttribute('data-content', 'private')
  await exportPlot(svg, '结果/对照', 180, 'svg')
  const [name, xml, mime] = vi.mocked(downloadText).mock.lastCall!
  expect(name).toBe('结果-对照.svg')
  expect(mime).toBe('image/svg+xml')
  expect(xml).not.toMatch(/onload|private|<script>/)
  const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement
  expect(parsed.namespaceURI).toBe(svg.namespaceURI)
  expect(parsed.getAttribute('width')).toBe('180mm')
  expect(parsed.getAttribute('height')).toBe('120mm')
  expect(parsed.querySelector('g')!.getAttribute('fill')).toBe('#0a579b')
  expect(parsed.querySelector('text')!.textContent).toBe('A & B <script>Δ</script>')
  expect(svg.getAttribute('width')).toBe('100%')
  svg.querySelector('path')!.setAttribute('stroke', 'url(https://example.invalid)')
  await expect(exportPlot(svg, '图', 85, 'svg')).rejects.toThrow('纯色')
  svg.innerHTML = '<image href="https://example.invalid"/>'
  await expect(exportPlot(svg, '图', 85, 300)).rejects.toThrow('元素')
  expect(downloadText).toHaveBeenCalledTimes(1)
})

it('所有内置图形的几何、颜色和文字均与预览一致', async () => {
  async function check(markup: string, name: string, width: 85 | 180) {
    const host = document.createElement('div')
    host.innerHTML = markup
    const svg = host.querySelector('svg')!
    await exportPlot(svg, name, width, 'svg')
    const xml = vi.mocked(downloadText).mock.lastCall![1]
    const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement
    expect(parsed.children.length).toBe(svg.children.length)
    for (const [i, child] of Array.from(svg.children).entries())
      expect(child.isEqualNode(parsed.children[i]), name + ' ' + child.outerHTML).toBe(true)
  }
  for (const kind of ['line', 'bar', 'scatter', 'box', 'histogram'] as const) {
    const plot = plotExample(kind)
    const data = analyse(plot, parsePlotTable(plot.text))
    await check(renderToStaticMarkup(createElement(Figure, { plot, data })), plot.name, plot.width)
  }
  for (const key of ['fusion', 'encoder', 'contrast', 'challenge'] as const) {
    const diagram = diagramTemplate(key)
    diagram.sketch = key === 'fusion'
    await check(renderToStaticMarkup(createElement(DiagramSvg, { diagram })), diagram.name, diagram.width)
  }
})

it('图片节点随 SVG、PNG 和文稿快照导出，只允许纯本地 PNG', async () => {
  renderer()
  const store = vi.spyOn(database, 'storePdf').mockResolvedValue()
  const p = createProject('框架图')
  const src = 'data:image/png;base64,' + Buffer.from(png).toString('base64')
  const diagram = diagramTemplate('fusion')
  diagram.nodes.push({ ...newNode('image', 10, 20), w: 160, h: 80, src })
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(createElement(DiagramSvg, { diagram }))
  const svg = host.querySelector('svg')!
  svg.querySelector('image')!.setAttribute('onload', 'bad()')
  await exportPlot(svg, '模型', 180, 'svg')
  const xml = vi.mocked(downloadText).mock.lastCall![1]
  const item = new DOMParser().parseFromString(xml, 'image/svg+xml').querySelector('image')!
  expect(item.getAttribute('href')).toBe(src)
  expect(item.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet')
  expect(item.getAttribute('width')).toBe('160')
  expect(item.hasAttribute('onload')).toBe(false)
  await exportPlot(svg, '模型', 180, 600)
  await insertPlot(svg, '模型', 180, p, (change) => change(p))
  expect(downloadPackage).toHaveBeenCalledOnce()
  expect(store).toHaveBeenCalledOnce()
  expect(currentDraft(p).blocks[0]).toMatchObject({ figure: true, embedded: true, text: '模型' })
  svg.querySelector('image')!.setAttribute('href', 'data:image/svg+xml;base64,PHN2Zy8+')
  await expect(exportPlot(svg, '模型', 180, 'svg')).rejects.toThrow('图片')
  await expect(insertPlot(svg, '模型', 180, p, (change) => change(p))).rejects.toThrow('图片')
  expect(downloadText).toHaveBeenCalledOnce()
  expect(store).toHaveBeenCalledOnce()
})

it('PNG 同时设置像素宽高和物理分辨率，已有密度信息不重复', async () => {
  const draw = renderer()
  for (const [width, dpi, x, y, density] of [
    [85, 300, 1004, 669, 11811],
    [180, 600, 4252, 2835, 23622],
  ] as const) {
    await exportPlot(figure(), '图', width, dpi)
    expect(draw).toHaveBeenLastCalledWith(expect.anything(), 0, 0, x, y)
    const bytes = new Uint8Array(vi.mocked(downloadPackage).mock.lastCall![1])
    expect(pngSize(bytes)).toEqual(pngSize(png))
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(37)).toBe(0x70485973)
    expect(view.getUint32(41)).toBe(density)
    expect(view.getUint32(45)).toBe(density)
    expect(view.getUint8(49)).toBe(1)
    expect(pngWithDensity(bytes, dpi)).toEqual(bytes)
  }
  const tall = figure()
  tall.setAttribute('viewBox', '0 0 500 500')
  await expect(exportPlot(tall, '图', 180, 600)).rejects.toThrow('像素过多')
  expect(downloadPackage).toHaveBeenCalledTimes(2)
})

it('文稿插图取当前段后位置，独立原件可读取、纳入备份和撤销', async () => {
  renderer()
  const store = vi.spyOn(database, 'storePdf').mockResolvedValue()
  const p = createProject('测试')
  const d = currentDraft(p)
  const before = [newBlock('前段'), newBlock('后段')]
  d.blocks = [...before]
  d.cursor = { blockId: before[0].id, offset: 1 }
  await insertPlot(figure(), ' 图题 ', 85, p, (change) => change(p))
  const block = d.blocks[1]
  expect(block).toMatchObject({ embedded: true, figure: true, text: '图题' })
  expect(d.cursor?.blockId).toBe(block.id)
  const [id, bytes] = store.mock.lastCall!
  const restored = decodeManifest(manifest({ active: p.id, projects: [p] }))
  expect(restored).toMatchObject({ version: 2, files: [{ id, size: bytes.length, kind: 'png' }] })
  vi.spyOn(database, 'readPdf').mockResolvedValue(bytes)
  const copy = currentDraft(restored.projects[0]).blocks[1]
  expect(copy).toEqual(block)
  expect(await blockFigure(copy)).toMatchObject({ width: 4, height: 2 })
  undo(d)
  expect(d.blocks).toEqual(before)
  const modified = structuredClone(p)
  currentDraft(modified).blocks[0].text = '已改变'
  await expect(insertPlot(figure(), '图题', 85, p, (change) => change(modified))).rejects.toThrow(
    '文稿已改变',
  )
  expect(currentDraft(modified).blocks).toHaveLength(2)
})

it('可选其他文稿与插入段落，位置过期时不新增附件', async () => {
  renderer()
  const store = vi.spyOn(database, 'storePdf').mockResolvedValue()
  const p = createProject('测试')
  const initial = currentDraft(p)
  const draft = newDraft('补充材料')
  draft.blocks = [newBlock('方法'), newBlock('结果')]
  p.drafts.push(draft)
  const target = { id: draft.id, after: draft.blocks[0].id, baseline: '方法' }
  const insert = (baseline: string) =>
    insertPlot(figure(), '对比', 180, p, (change) => change(p), { ...target, baseline })
  await expect(insert('旧方法')).rejects.toThrow('文稿已改变')
  expect(store).not.toHaveBeenCalled()
  await insert(target.baseline)
  expect(currentDraft(p)).toBe(draft)
  expect(initial.blocks).toHaveLength(1)
  expect(draft.blocks.map((b) => b.text)).toEqual(['方法', '对比', '结果'])
})
