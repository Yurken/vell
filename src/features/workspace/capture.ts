// A single-page image document reuses the reader, citation coordinates and backup storage.
function asPdf(jpeg: Uint8Array, w: number, h: number, name: string) {
  const encode = new TextEncoder()
  const parts: BlobPart[] = []
  const offsets: number[] = []
  let length = 0
  const write = (s: string) => {
    const bytes = encode.encode(s)
    parts.push(bytes)
    length += bytes.length
  }
  const obj = () => {
    offsets.push(length)
    write(offsets.length + ' 0 obj\n')
  }
  write('%PDF-1.4\n')
  obj()
  write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')
  obj()
  write('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')
  obj()
  write(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
      w +
      ' ' +
      h +
      '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
  )
  obj()
  write(
    '<< /Type /XObject /Subtype /Image /Width ' +
      w +
      ' /Height ' +
      h +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
      jpeg.length +
      ' >>\nstream\n',
  )
  parts.push(new Uint8Array(jpeg))
  length += jpeg.length
  write('\nendstream\nendobj\n')
  const content = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im0 Do Q\n'
  obj()
  write('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream\nendobj\n')
  const xref = length
  write('xref\n0 6\n0000000000 65535 f \n')
  for (const offset of offsets) write(String(offset).padStart(10, '0') + ' 00000 n \n')
  write('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n')
  return new File(parts, name + '.pdf', { type: 'application/pdf' })
}
export async function captureFile(file: File, title: string) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 16 * 1024 ** 2)
    throw Error('请选择不超过 16 MiB 的 PNG、JPEG 或 WebP 图片')
  const bitmap = await createImageBitmap(file)
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 32_000_000)
      throw Error('图片过大，请先裁剪。')
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height))
    const w = (canvas.width = Math.max(1, Math.round(bitmap.width * scale)))
    const h = (canvas.height = Math.max(1, Math.round(bitmap.height * scale)))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, w, h)
    context.drawImage(bitmap, 0, 0, w, h)
    const jpeg = await new Promise<Blob>((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(Error('图片转换失败'))), 'image/jpeg', 0.96),
    )
    return asPdf(new Uint8Array(await jpeg.arrayBuffer()), w, h, title)
  } finally {
    bitmap.close()
  }
}
