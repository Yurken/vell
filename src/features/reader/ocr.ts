import { invoke } from '@tauri-apps/api/core'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Prepare, Source } from '../../shared/model'
import { areaRect } from './annotations'

export type Input = File | { pdf: PDFDocumentProxy; source: Source }

export function ocrQuestion(
  image: Input,
  text: string,
  translate: boolean,
  onAccepted: () => void,
): Parameters<Prepare>[0] {
  const anchor = image instanceof File ? undefined : image.source
  // The result is a transcription, never a quote. Do not attach nearby captions.
  const source = anchor && { paperId: anchor.paperId, page: anchor.page, rect: anchor.rect, quote: '' }
  const label = source ? '框选识别 · 第 ' + source.page + ' 页' : '截图识别'
  return {
    prompt: translate ? '翻译识别文本，保留文献编号、数值和单位。' : '解释识别文本，标明可能的识别错误。',
    materials: [{ label, source, text: text.trim(), captureOrigin: 'ocr' }],
    isolated: true,
    onAccepted,
  }
}

export function dimensions(w: number, h: number, scale = 1) {
  if (!Number.isFinite(w * h) || w <= 0 || h <= 0) throw Error('无法识别空白区域。')
  const factor = Math.min(scale, 4096 / Math.max(w, h), Math.sqrt(8_000_000 / (w * h)))
  return { width: Math.max(1, Math.floor(w * factor)), height: Math.max(1, Math.floor(h * factor)), factor }
}

export async function canvasFor(image: Input) {
  const canvas = document.createElement('canvas')
  if (image instanceof File) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(image.type) || image.size > 16 * 1024 ** 2)
      throw Error('请选择不超过 16 MiB 的 PNG、JPEG 或 WebP 图片。')
    const bitmap = await createImageBitmap(image)
    try {
      if (bitmap.width * bitmap.height > 32_000_000) throw Error('图片过大，请先裁剪。')
      const { width, height } = dimensions(bitmap.width, bitmap.height)
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(bitmap, 0, 0, width, height)
    } finally {
      bitmap.close()
    }
  } else {
    const { source, pdf } = image
    const page = await pdf.getPage(source.page)
    const base = page.getViewport({ scale: 1 })
    const box = source.rect && areaRect(source.rect, base.width, base.height)
    if (!box) throw Error('请在当前页面重新框选。')
    const { width, height, factor } = dimensions(box.width, box.height, 3)
    canvas.width = width
    canvas.height = height
    await page.render({
      canvas,
      viewport: page.getViewport({ scale: factor }),
      background: '#fff',
      transform: [1, 0, 0, 1, -box.left * factor, -box.top * factor],
    }).promise
  }
  return canvas
}

async function toBytes(canvas: HTMLCanvasElement) {
  const png = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('无法转换图片。'))), 'image/png'),
  )
  if (png.size > 8 * 1024 ** 2) throw Error('图片过大，请缩小识别范围。')
  return new Uint8Array(await png.arrayBuffer())
}

export async function recognize(image: Input, language: string, signal: AbortSignal) {
  const canvas = await canvasFor(image)
  try {
    if (signal.aborted) return ''
    const bytes = await toBytes(canvas)
    if (signal.aborted) return ''
    const text = await invoke<string>('recognize_text', bytes, { headers: { 'x-vell-language': language } })
    if (!text.trim()) throw Error('没有识别到文字。请缩小选区或更换语言。')
    return text.trim()
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
