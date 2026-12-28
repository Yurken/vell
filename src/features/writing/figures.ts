import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Source, Draft } from '../../shared/model'
import { database } from '../workspace/storage'
import { areaRect, anchorKey } from '../reader/annotations'

type Figure = { data: string; width: number; height: number }
const cache = new Map<string, Promise<Figure>>()
let rendering = Promise.resolve()

async function render(source: Source): Promise<Figure> {
  const { rect, page, paperId } = source
  if (!rect) throw Error('图像缺少位置')
  const assets = new URL(import.meta.env.BASE_URL + 'pdfjs/', document.baseURI).href
  const task = getDocument({
    data: new Uint8Array(await database.readPdf(paperId)),
    isEvalSupported: false,
    cMapUrl: assets + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/',
  })
  try {
    const doc = await task.promise
    const item = await doc.getPage(page)
    const base = item.getViewport({ scale: 1 })
    const bounds = areaRect(rect, base.width, base.height)
    if (!bounds) throw Error('图像位置无效')
    const scale = Math.min(2.5, 1800 / Math.max(bounds.width, bounds.height))
    const viewport = item.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(bounds.width * scale))
    canvas.height = Math.max(1, Math.ceil(bounds.height * scale))
    await item.render({
      canvas,
      viewport,
      background: '#fff',
      transform: [1, 0, 0, 1, -bounds.left * scale, -bounds.top * scale],
    }).promise
    return { data: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height }
  } finally {
    await task.destroy()
  }
}

// Render at most one PDF region at a time. Originals are immutable and content-addressed.
export function figureFor(source: Source) {
  const key = anchorKey(source)
  const found = cache.get(key)
  if (found) return found
  const pending = rendering
    .then(() => render(source))
    .catch(() => {
      cache.delete(key)
      throw Error('无法读取第 ' + source.page + ' 页插图，请检查 PDF 原件。')
    })
  rendering = pending.then(
    () => {},
    () => {},
  )
  if (cache.size >= 6) cache.delete(cache.keys().next().value!)
  cache.set(key, pending)
  return pending
}

export async function draftFigures(d: Draft) {
  const result = new Map<number, Figure>()
  let size = 0,
    pixels = 0
  for (const [i, b] of d.blocks.entries()) {
    if (!b.figure || !b.source?.rect) continue
    const fig = await figureFor(b.source)
    size += fig.data.length * 0.75
    pixels += fig.width * fig.height
    if (size > 32 * 1024 ** 2 || pixels > 32_000_000 || result.size >= 64)
      throw Error('插图总量过大，请按章节导出。')
    result.set(i, fig)
  }
  return result
}
