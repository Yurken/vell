import { checkImageSize, dimensions, MAX_IMAGE, pngSize } from '../attachments/images'

const edgeLimit = 1200
const byteLimit = 1024 ** 2
const prefix = 'data:image/png;base64,'
const invalid = '请选择有效的 PNG 或 JPEG 图片。'

// Restored projects must never supply an address, SVG or animated image.
export function validRaster(src: unknown): src is string {
  if (typeof src !== 'string' || !src.startsWith(prefix)) return false
  const data = src.slice(prefix.length)
  if (!data || data.length > Math.ceil(byteLimit / 3) * 4 || data.length % 4) return false
  try {
    const decoded = atob(data)
    if (decoded.length > byteLimit || btoa(decoded) !== data) return false
    const bytes = new Uint8Array(decoded.length)
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i)
    const { width, height } = pngSize(bytes)
    return Math.max(width, height) <= edgeLimit
  } catch {
    return false
  }
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取图片。'))
    reader.readAsDataURL(blob)
  })
}

export async function readRaster(file: File) {
  if (!file.size || file.size > MAX_IMAGE) throw Error('请选择不超过 16 MiB 的 PNG 或 JPEG 图片。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const { format } = dimensions(bytes)
  const mime = 'image/' + format
  if (file.type && file.type !== mime) throw Error(invalid)
  if (format === 'png') pngSize(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime })).catch(() => {
    throw Error(invalid)
  })
  const canvas = document.createElement('canvas')
  try {
    const { width, height } = checkImageSize(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法处理图片。')
    const longest = Math.max(width, height)
    // Always draw from the original bitmap, remove source metadata and preserve transparency.
    let edge = Math.min(longest, edgeLimit)
    for (;;) {
      const w = Math.max(1, Math.round((width * edge) / longest))
      const h = Math.max(1, Math.round((height * edge) / longest))
      canvas.width = w
      canvas.height = h
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, w, h)
      const encoded = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((value) => (value?.size ? resolve(value) : reject(Error(invalid))), 'image/png'),
      )
      if (encoded.size <= byteLimit) {
        const src = await dataUrl(encoded)
        if (!validRaster(src)) throw Error(invalid)
        return { src, w, h }
      }
      if (edge <= 320) throw Error('图片压缩后仍超过 1 MiB，请先裁剪。')
      edge = Math.max(320, Math.floor(edge * 0.92 * Math.sqrt(byteLimit / encoded.size)))
    }
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
