import { renderRaster } from '../attachments/renderRaster'
import { pngSize } from '../attachments/images'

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

export async function readRaster(file: File) {
  const result = await renderRaster(file, { edgeLimit, byteLimit })
  if (!validRaster(result.src)) throw Error(invalid)
  return result
}
