export const MAX_IMAGE = 16 * 1024 ** 2
const PNG = [137, 80, 78, 71, 13, 10, 26, 10]
const invalid = '图片无效，请选择 PNG 或 JPEG 文件。'
export function checkImageSize(width: number, height: number) {
  if (!(width > 0 && height > 0)) throw Error(invalid)
  if (width > 8192 || height > 8192 || width * height > 16_000_000)
    throw Error('图片像素过多，最长边不能超过 8192 像素，总像素不能超过 1600 万。')
  return { width, height }
}
function viewOf(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
export function dimensions(bytes: Uint8Array) {
  if (!bytes.length || bytes.length > MAX_IMAGE) throw Error('图片为空或超过 16 MiB。')
  const view = viewOf(bytes)
  if (PNG.every((v, i) => v === bytes[i])) {
    if (bytes.length < 45 || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452)
      throw Error(invalid)
    return { format: 'png', ...checkImageSize(view.getUint32(16), view.getUint32(20)) }
  }
  if (bytes[0] !== 255 || bytes[1] !== 216) throw Error(invalid)
  // Bound the frame before asking the browser to allocate the decoded image.
  let i = 2
  while (i + 4 < bytes.length && bytes[i] === 255) {
    while (bytes[i] === 255) i++
    const tag = bytes[i++]
    if (i + 2 > bytes.length || tag === 218 || tag === 217) break
    const n = view.getUint16(i)
    if (n < 2 || i + n > bytes.length) break
    if (tag >= 192 && tag <= 194 && n >= 8)
      return { format: 'jpeg', ...checkImageSize(view.getUint16(i + 5), view.getUint16(i + 3)) }
    i += n
  }
  throw Error(invalid)
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let j = 0; j < 8; j++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1
  return n >>> 0
})
function checksum(bytes: Uint8Array, start: number, end: number) {
  let n = 0xffffffff
  for (let i = start; i < end; i++) n = crcTable[(n ^ bytes[i]) & 255] ^ (n >>> 8)
  return (n ^ 0xffffffff) >>> 0
}
export function pngSize(bytes: Uint8Array) {
  const { format, width, height } = dimensions(bytes)
  if (format !== 'png') throw Error(invalid)
  const view = viewOf(bytes)
  let data = false
  for (let i = 8; i + 12 <= bytes.length; ) {
    const length = view.getUint32(i),
      type = view.getUint32(i + 4)
    if (
      length > bytes.length - i - 12 ||
      checksum(bytes, i + 4, i + 8 + length) !== view.getUint32(i + 8 + length)
    )
      throw Error(invalid)
    if (type === 0x49484452 && i !== 8) throw Error(invalid)
    i += 12 + length
    if (type === 0x49444154 && length) data = true
    if (type === 0x6163544c || type === 0x6663544c || type === 0x66644154)
      throw Error('请先将动图导出为静态图片。')
    if (type === 0x49454e44 && length === 0 && data && i === bytes.length) return { width, height }
  }
  throw Error(invalid)
}

// Canvas encoders may omit the resolution or write a fixed screen density.
// Use one physical-size chunk before the first IDAT, keeping the pixels intact.
export function pngWithDensity(bytes: Uint8Array<ArrayBuffer>, dpi: 300 | 600) {
  pngSize(bytes)
  const source = viewOf(bytes)
  const output = new Uint8Array(bytes.length + 21)
  const view = viewOf(output)
  output.set(bytes.subarray(0, 33)) // Signature + IHDR.
  view.setUint32(33, 9)
  view.setUint32(37, 0x70485973) // pHYs
  const perMetre = Math.round(dpi / 0.0254)
  view.setUint32(41, perMetre)
  view.setUint32(45, perMetre)
  output[49] = 1
  view.setUint32(50, checksum(output, 37, 50))
  let offset = 54
  for (let i = 33; i < bytes.length; ) {
    const next = i + 12 + source.getUint32(i)
    if (source.getUint32(i + 4) !== 0x70485973) {
      output.set(bytes.subarray(i, next), offset)
      offset += next - i
    }
    i = next
  }
  if (offset > MAX_IMAGE) throw Error('图片超过 16 MiB，请降低分辨率。')
  return offset === output.length ? output : output.slice(0, offset)
}

// Remove optional chunks such as text and EXIF when material leaves the project.
export function renderedPng(bytes: Uint8Array<ArrayBuffer>) {
  const view = viewOf(bytes)
  const parts: BlobPart[] = [bytes.subarray(0, 8)]
  for (let i = 8; i + 12 <= bytes.length; ) {
    const type = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
    const next = i + 12 + view.getUint32(i)
    if (['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'sRGB', 'gAMA', 'cHRM'].includes(type))
      parts.push(bytes.subarray(i, next))
    i = next
  }
  return new Blob(parts, { type: 'image/png' })
}

export async function verifyPng(bytes: Uint8Array<ArrayBuffer>) {
  pngSize(bytes)
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(renderedPng(bytes)).catch(() => {
      throw Error(invalid)
    })
    bitmap.close()
  }
}

export async function normalizeImage(bytes: Uint8Array<ArrayBuffer>) {
  const { format } = dimensions(bytes)
  if (format === 'png') pngSize(bytes)
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/' + format })).catch(() => {
    throw Error(invalid)
  })
  const canvas = document.createElement('canvas')
  try {
    checkImageSize(bitmap.width, bitmap.height)
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw Error('无法处理图片。')
    context.drawImage(bitmap, 0, 0)
    const encoded = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error(invalid))), 'image/png'),
    )
    if (encoded.size > MAX_IMAGE) throw Error('转为 PNG 后超过 16 MiB，请降低图片分辨率。')
    const result = new Uint8Array(await encoded.arrayBuffer())
    pngSize(result)
    return result
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}
