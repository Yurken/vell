export type RenderedFigure = { data: string; width: number; height: number; resized?: boolean }
export type FigureFormat = 'word' | 'tex' | 'original'
export const wordPixels = 4_000_000
export const texPixels = 8_000_000
export const texBase64Limit = 8 * 1024 ** 2
export const pngPrefix = 'data:image/png;base64,'

function encode(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob && blob.size ? resolve(blob) : reject(Error('插图编码失败。'))),
      'image/png',
    ),
  )
}
function dataURL(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取插图副本。'))
    reader.readAsDataURL(blob)
  })
}

// Only the derivative leaves this function. Every retry samples the same original
// pixels, since re-encoding a noisy PNG can exceed the limit even after resizing.
export async function scaleFigure(original: RenderedFigure, format: FigureFormat): Promise<RenderedFigure> {
  if (format === 'original') return original
  const pixels = format === 'word' ? wordPixels : texPixels
  const limit = format === 'word' ? Infinity : texBase64Limit
  const encoded = original.data.length - pngPrefix.length
  const area = original.width * original.height
  if (area <= pixels && encoded <= limit) return original
  const image = new Image()
  const canvas = document.createElement('canvas')
  try {
    image.src = original.data
    await image.decode()
    if (image.naturalWidth !== original.width || image.naturalHeight !== original.height)
      throw Error('插图尺寸无效。')
    let ratio = Math.min(Math.sqrt(pixels / area), Math.sqrt(limit / encoded))
    for (;;) {
      let width = Math.max(1, Math.round(original.width * ratio))
      let height = Math.max(1, Math.round(original.height * ratio))
      if (width * height > pixels) {
        if (width >= height) width = Math.floor(pixels / height)
        else height = Math.floor(pixels / width)
      }
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('无法处理插图。')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, width, height)
      const blob = await encode(canvas)
      const size = Math.ceil(blob.size / 3) * 4
      if (size <= limit) return { data: await dataURL(blob), width, height, resized: true }
      if (width === 1 && height === 1) throw Error('插图体积超限。')
      ratio *= Math.min(0.9, Math.sqrt(limit / size))
    }
  } catch {
    throw Error('无法生成插图副本，请核对原图或降低图片分辨率。')
  } finally {
    canvas.width = canvas.height = 0
    image.removeAttribute('src')
  }
}
