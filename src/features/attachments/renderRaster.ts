import { checkImageSize, dimensions, MAX_IMAGE, pngSize } from './images'

type RasterLimits = { edgeLimit: number; byteLimit: number; allowWebp?: boolean }

// Check the dimensions in each WebP header before allocating a full bitmap.
function checkWebp(bytes: Uint8Array, invalid: string) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = String.fromCharCode(...bytes.subarray(12, 16))
  if (tag === 'VP8 ' && bytes.length >= 30)
    return checkImageSize(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
  if (tag === 'VP8L' && bytes.length >= 25) {
    const size = view.getUint32(21, true)
    return checkImageSize((size & 0x3fff) + 1, ((size >>> 14) & 0x3fff) + 1)
  }
  if (tag === 'VP8X' && bytes.length >= 30) {
    if (bytes[20] & 2) throw Error('请先将动图导出为静态图片。')
    return checkImageSize((view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1)
  }
  throw Error(invalid)
}

async function decode(file: File, allowWebp?: boolean) {
  if (!file.size || file.size > MAX_IMAGE) throw Error('图片为空或超过 16 MiB，请先裁剪。')
  const invalid = allowWebp ? '请粘贴有效的 PNG、JPEG 或 WebP 图片。' : '请选择有效的 PNG 或 JPEG 图片。'
  const bytes = new Uint8Array(await file.arrayBuffer())
  const webp = allowWebp && /^RIFF[\s\S]{4}WEBP/.test(String.fromCharCode(...bytes.subarray(0, 12)))
  const format = webp ? 'webp' : dimensions(bytes).format
  if (format === 'png') pngSize(bytes)
  if (format === 'webp') checkWebp(bytes, invalid)
  const type = 'image/' + format
  const mime = file.type.replace(/^image\/jpg$/, 'image/jpeg').replace(/^image\/x-png$/, 'image/png')
  if (mime && mime !== type) throw Error(invalid)
  return createImageBitmap(new Blob([bytes], { type })).catch(() => {
    throw Error(invalid)
  })
}

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取图片。'))
    reader.readAsDataURL(blob)
  })
}

export async function renderRaster(file: File, { edgeLimit, byteLimit, allowWebp }: RasterLimits) {
  const bitmap = await decode(file, allowWebp)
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
        canvas.toBlob(
          (value) => (value?.size ? resolve(value) : reject(Error('无法编码图片。'))),
          'image/png',
        ),
      )
      if (encoded.size <= byteLimit) {
        const src = await dataUrl(encoded)
        return { src, w, h }
      }
      if (edge <= 320) throw Error('图片压缩后仍过大，请先裁剪。')
      edge = Math.max(320, Math.floor(edge * 0.92 * Math.sqrt(byteLimit / encoded.size)))
    }
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
