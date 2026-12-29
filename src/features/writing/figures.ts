import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { Source, Draft, Attachment } from '../../shared/model'
import { imageFile, type FigureInput } from './figureRules'
export type { FigureInput } from './figureRules'
import { imageFigure } from '../attachments/files'
import { database } from '../workspace/storage'
import { areaRect, anchorKey } from '../reader/annotations'
import {
  scaleFigure,
  pngPrefix,
  type RenderedFigure as Figure,
  type FigureFormat,
} from '../tools/scaleFigure'

const cache = new Map<string, Promise<Figure>>()
let rendering = Promise.resolve()
const decoding = new Map<string, Promise<Figure>>()

// A full-resolution PNG may occupy 64 MB when decoded. Coalesce
// concurrent views, but verify the file afresh on each subsequent export.
function storedFigure(file: Attachment) {
  const key = JSON.stringify([file.id, file.size])
  const existing = decoding.get(key)
  if (existing) return existing
  const task = rendering.then(() => imageFigure(file)).finally(() => decoding.delete(key))
  rendering = task.then(
    () => {},
    () => {},
  )
  decoding.set(key, task)
  return task
}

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

export async function blockFigure(block: FigureInput): Promise<Figure> {
  const { image, source } = block
  if (image || block.embedded !== undefined) {
    // The PDF area only locates the original. Always show the verified copy,
    // even if the original PDF or an experiment with other attachments exists.
    return storedFigure(imageFile(block)).catch(() => {
      throw Error(
        block.embedded
          ? '嵌入插图不可用，请从文稿副本或备份恢复。'
          : '实验插图不可用，请检查原始附件或从备份恢复。',
      )
    })
  }
  if (!block.figure || block.section) throw Error('插图必须单独放在正文段落中。')
  if (!source?.rect || source.textRegion || !areaRect(source.rect, 1, 1))
    throw Error('插图缺少有效选区，请重新框选。')
  return figureFor(source)
}

export async function draftFigures(d: Pick<Draft, 'blocks'>, format: FigureFormat = 'original') {
  const result = new Map<number, Figure>()
  let size = 0,
    pixels = 0
  for (const [i, b] of d.blocks.entries()) {
    if (!b.figure && !b.image && b.embedded === undefined) continue
    if (result.size >= 64) throw Error('插图超过 64 张，请按章节导出。')
    const original = await blockFigure(b).catch((error: Error) => {
      throw Error('第 ' + (i + 1) + ' 段，' + error.message)
    })
    if (
      !original.data.startsWith(pngPrefix + 'iVBORw0KGgo') ||
      !Number.isSafeInteger(original.width) ||
      !Number.isSafeInteger(original.height) ||
      original.width < 1 ||
      original.height < 1
    )
      throw Error('第 ' + (i + 1) + ' 段插图无效，请检查原件。')
    const fig = b.image
      ? await scaleFigure(original, format).catch((error: Error) => {
          throw Error('第 ' + (i + 1) + ' 段，' + error.message)
        })
      : original
    const raw = fig.data.slice(pngPrefix.length)
    size += raw.length * 0.75 - (raw.endsWith('==') ? 2 : raw.endsWith('=') ? 1 : 0)
    pixels += fig.width * fig.height
    if (size > 32 * 1024 ** 2 || pixels > 32_000_000) throw Error('插图总量过大，请按章节导出。')
    result.set(i, fig)
  }
  return result
}

export async function inlineFigures(d: Pick<Draft, 'blocks'>) {
  const figures = await draftFigures(d)
  return new Map(Array.from(figures, ([i, fig]) => [i, fig.data]))
}
