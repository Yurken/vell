import { Unzip, UnzipInflate } from 'fflate'

const maxPackage = 32 * 1024 * 1024
const maxBody = 4 * 1024 * 1024
const maxParts = 2048
const path = 'word/document.xml'
const invalid = () => new Error('无法读取 DOCX 文件，请在 Word 中另存为标准 DOCX 后重试。')
const tooLarge = () => new Error('DOCX 正文解压后超过 4 MiB，请分章节导入。')

type Part = { local: number; size: number; expanded: number; crc: number; method: number }

// Locate the document in the ZIP directory without touching the contents of
// media, embedded files, macros, or relationship parts. Only single-disk,
// ordinary ZIP records fit the bounded package accepted by this reader.
function directory(view: DataView, warnings: Set<string>) {
  const u16 = (i: number) => view.getUint16(i, true)
  const u32 = (i: number) => view.getUint32(i, true)
  const end = view.byteLength
  let last = end - 22
  const earliest = Math.max(0, last - 65535)
  while (last >= earliest && (u32(last) !== 0x06054b50 || last + 22 + u16(last + 20) !== end)) last--
  if (last < earliest || u16(last + 4) || u16(last + 6) || u16(last + 8) !== u16(last + 10)) throw invalid()
  const count = u16(last + 10)
  if (count > maxParts) throw new Error('DOCX 包含的文件超过 2,048 项，请拆分后导入。')
  const start = u32(last + 16)
  if (start + u32(last + 12) !== last) throw invalid()
  let offset = start
  let part: Part | undefined
  const decoder = new TextDecoder()
  for (let n = 0; n < count; n++) {
    if (offset + 46 > last || u32(offset) !== 0x02014b50) throw invalid()
    const length = u16(offset + 28)
    const next = offset + 46 + length + u16(offset + 30) + u16(offset + 32)
    if (next > last) throw invalid()
    const name = decoder.decode(new Uint8Array(view.buffer, view.byteOffset + offset + 46, length))
    if (name === path) {
      if (part) throw new Error('DOCX 包含多份正文，无法确定要导入的版本。')
      if (u16(offset + 8) & 1) throw new Error('请先另存为未加密的 DOCX 文件。')
      part = {
        local: u32(offset + 42),
        size: u32(offset + 20),
        expanded: u32(offset + 24),
        crc: u32(offset + 16),
        method: u16(offset + 10),
      }
    } else if (/^word\/(?:footnotes|endnotes)\.xml$/i.test(name)) warnings.add('未导入脚注和尾注。')
    else if (/^word\/comments.*\.xml$/i.test(name)) warnings.add('未导入批注。')
    else if (/(?:^|\/)vbaProject\.bin$/i.test(name)) warnings.add('未导入宏。')
    offset = next
  }
  if (offset !== last) throw invalid()
  if (!part) throw new Error('未找到 Word 正文。请使用 DOCX 文稿。')
  if (part.expanded > maxBody) throw tooLarge()
  if (part.method !== 0 && part.method !== 8) throw invalid()
  const base = part.local
  if (base + 30 > start || u32(base) !== 0x04034b50 || u16(base + 6) & 1 || u16(base + 8) !== part.method)
    throw invalid()
  // With a data descriptor (bit 3), the local sizes and CRC may be zero.
  if (
    !(u16(base + 6) & 8) &&
    (u32(base + 14) !== part.crc || u32(base + 18) !== part.size || u32(base + 22) !== part.expanded)
  )
    throw invalid()
  const length = u16(base + 26)
  const payload = base + 30 + length + u16(base + 28)
  if (
    !part.size ||
    payload + part.size > start ||
    length !== path.length ||
    decoder.decode(new Uint8Array(view.buffer, view.byteOffset + base + 30, length)) !== path
  )
    throw invalid()
  return { ...part, payload }
}

// The streaming API does not verify CRC-32. Check the uncompressed bytes before
// parsing to avoid accepting a damaged paragraph as an intentional correction.
const checksums = Uint32Array.from({ length: 256 }, (_, i) => {
  let n = i
  for (let k = 0; k < 8; k++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

export function readBody(bytes: Uint8Array, warnings: Set<string>) {
  if (bytes.byteLength > maxPackage) throw new Error('DOCX 文件超过 32 MiB，请压缩插图或拆分文稿。')
  const part = directory(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), warnings)
  // Use the bounded central-directory span for both regular files and ZIP data
  // descriptors. Do not let a second local header or an extra field start a decoder.
  const header = new Uint8Array(30 + path.length)
  const view = new DataView(header.buffer)
  view.setUint32(0, 0x04034b50, true)
  view.setUint16(4, 20, true)
  view.setUint16(8, part.method, true)
  view.setUint32(14, part.crc, true)
  view.setUint32(18, part.size, true)
  view.setUint32(22, part.expanded, true)
  view.setUint16(26, path.length, true)
  header.set(new TextEncoder().encode(path), 30)
  const chunks: Uint8Array[] = []
  let size = 0,
    crc = 0xffffffff,
    finished = false
  const zip = new Unzip((file) => {
    file.ondata = (error, data, final) => {
      if (error) throw error
      size += data.length
      if (size > maxBody) throw tooLarge()
      for (const byte of data) crc = (crc >>> 8) ^ checksums[(crc ^ byte) & 255]
      if (data.length) chunks.push(data)
      finished = final
    }
    file.start()
  })
  zip.register(UnzipInflate)
  try {
    zip.push(header, false)
    const end = part.payload + part.size
    for (let i = part.payload; i < end; i += 1024) {
      zip.push(bytes.subarray(i, Math.min(i + 1024, end)), i + 1024 >= end)
    }
  } catch {
    if (size > maxBody) throw tooLarge()
    throw invalid()
  }
  if (!finished || size !== part.expanded || ~crc >>> 0 !== part.crc) throw invalid()
  // Allocate only after counting the actual expansion, never from an archive hint.
  const xml = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    xml.set(chunk, at)
    at += chunk.byteLength
  }
  const encoding =
    xml[0] === 0xff || xml[1] === 0 ? 'utf-16le' : xml[0] === 0xfe || xml[0] === 0 ? 'utf-16be' : 'utf-8'
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(xml)
  } catch {
    throw new Error('DOCX 正文编码无法识别，请重新另存文稿。')
  }
}
