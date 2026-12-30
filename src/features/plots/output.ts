import { downloadText } from '../../shared/files'
import { currentDraft, newBlock, type EditProject, type Project } from '../../shared/model'
import { storeRenderedPng } from '../attachments/files'
import { checkImageSize, pngSize, pngWithDensity } from '../attachments/images'
import { insertBatch } from '../experiments/comparisonData'
import { destination, type Destination } from '../experiments/InsertionFields'
import { downloadPackage } from '../tools/packages'
import { safeName } from '../tools/shared'
import { validRaster } from './raster'
import rules from './plotSvg.txt?raw'

type Width = 85 | 180
type PngSize = 300 | 600 | 'canvas'
const namespace = 'http://www.w3.org/2000/svg'
const [elements, ...attributes] = rules.trim().split(/\r?\n/)
const tags = new Set(elements.split(/\s+/))
const allowed = new Set(attributes.join(' ').split(/\s+/))

// Copy only static geometry and text, never the surrounding UI, handlers or links.
// The desktop save command shares the same vocabulary.
function copyElement(source: Element, depth = 0) {
  if (
    depth >= 32 ||
    source.namespaceURI !== namespace ||
    (depth ? !tags.has(source.localName) : source.localName !== 'svg')
  )
    throw Error('图中包含无法导出的元素。')
  const copy = document.createElementNS(namespace, source.localName)
  if (source.localName === 'image') {
    const src = source.getAttribute('href')
    if (!validRaster(src) || source.hasChildNodes() || source.hasAttribute('xlink:href'))
      throw Error('图片元素无效，请重新选择本地图片。')
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = Number(source.getAttribute(key))
      if (!Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0))
        throw Error('图片尺寸或位置无效。')
      copy.setAttribute(key, String(value))
    }
    copy.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    copy.setAttribute('href', src)
    return copy
  }
  for (const { name, value } of source.attributes) {
    if (!allowed.has(name)) continue
    if ((name === 'fill' || name === 'stroke') && !/^[a-z0-9#]+$/i.test(value))
      throw Error('请使用纯色填充和描边。')
    copy.setAttribute(name, value)
  }
  for (const node of source.childNodes) {
    if (node instanceof Element) copy.append(copyElement(node, depth + 1))
    else if (node instanceof Text) copy.append(node.data.replace(/\p{Cc}/gu, ' '))
  }
  return copy
}

function plotHeight(svg: SVGSVGElement, width: Width) {
  const box = svg.viewBox.baseVal
  if (!(box.width > 0 && box.height > 0)) throw Error('请先生成绘图预览。')
  return (width * box.height) / box.width
}

function plotXml(svg: SVGSVGElement, width: string, height: string) {
  const copy = copyElement(svg)
  copy.setAttribute('width', width)
  copy.setAttribute('height', height)
  return new XMLSerializer().serializeToString(copy)
}

export async function plotPng(svg: SVGSVGElement, width: Width, dpi: PngSize) {
  const box = svg.viewBox.baseVal
  const pixels =
    dpi === 'canvas'
      ? checkImageSize(box.width, box.height)
      : checkImageSize(Math.round((width * dpi) / 25.4), Math.round((plotHeight(svg, width) * dpi) / 25.4))
  const xml = plotXml(svg, String(pixels.width), String(pixels.height))
  const canvas = document.createElement('canvas')
  const image = new Image()
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }))
  try {
    image.src = url
    await image.decode().catch(() => {
      throw Error('无法渲染绘图，请检查图中文字。')
    })
    canvas.width = pixels.width
    canvas.height = pixels.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法生成图片，请降低分辨率。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => (png ? resolve(png) : reject(Error('无法生成 PNG 图片。'))), 'image/png'),
    )
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (dpi !== 'canvas') return pngWithDensity(bytes, dpi)
    pngSize(bytes)
    return bytes
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0
  }
}

export function plotSvg(svg: SVGSVGElement, width: Width) {
  const height = Number(plotHeight(svg, width).toFixed(4))
  return plotXml(svg, width + 'mm', height + 'mm')
}

export async function exportPlot(svg: SVGSVGElement, title: string, width: Width, format: 'svg' | PngSize) {
  const name = safeName(title)
  if (format === 'svg') {
    return downloadText(name + '.svg', plotSvg(svg, width), 'image/svg+xml')
  }
  return downloadPackage('png', await plotPng(svg, width, format), name)
}

export async function insertPlot(
  svg: SVGSVGElement,
  caption: string,
  width: Width,
  project: Project,
  edit: EditProject,
  target: Destination = destination(currentDraft(project)),
) {
  function placement(p: Project) {
    if (p.id !== project.id) return
    const draft = p.drafts.find((d) => d.id === target.id)
    const index = draft?.blocks.findIndex((b) => b.id === target.after && b.text === target.baseline) ?? -1
    if (draft && index >= 0) return { draft, index }
  }
  const stale = '文稿已改变，请重新确认插入位置。'
  if (!placement(project)) throw Error(stale)
  const text = caption.trim() || '绘图'
  const image = await storeRenderedPng(safeName(text) + '.png', await plotPng(svg, width, 300))
  let inserted = false
  edit((p) => {
    const current = placement(p)
    if (!current) return
    insertBatch(p, current.draft, target.after, current.index, [
      { ...newBlock(text), image, embedded: true, figure: true },
    ])
    inserted = true
  })
  if (!inserted) throw Error(stale)
}
