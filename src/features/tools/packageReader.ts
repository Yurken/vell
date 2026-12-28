import {
  checkPaths,
  maxFiles,
  maxList,
  maxPart,
  maxZip,
  checksums,
  tooMany,
  tooLarge,
  unsupported,
} from './packageFormat'

type Entry = {
  path: string
  local: number
  count: number
  flags: number
  method: number
  size: number
  packed: number
  crc: number
}

async function view(blob: Blob, start: number, end: number) {
  if (start < 0 || end < start || end > blob.size) throw Error(unsupported)
  const data = await blob.slice(start, end).arrayBuffer()
  if (data.byteLength !== end - start) throw Error(unsupported)
  return new DataView(data)
}

function name(data: DataView, at: number, length: number) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      new Uint8Array(data.buffer, at, length),
    )
  } catch {
    throw Error(unsupported)
  }
}

// Accept the narrow ZIP layout used by the project writer: a single disk, no
// descriptors, extra fields, encrypted entries, ZIP64, comments or directories.
export async function directory(file: Blob) {
  if (file.size > maxZip) throw Error(tooLarge)
  const end = file.size - 22
  const footer = await view(file, end, file.size)
  const count = footer.getUint16(10, true)
  const length = footer.getUint32(12, true)
  const start = footer.getUint32(16, true)
  if (count > maxFiles) throw Error(tooMany)
  if (
    !count ||
    footer.getUint32(0, true) !== 0x06054b50 ||
    footer.getUint32(4, true) ||
    footer.getUint16(8, true) !== count ||
    footer.getUint16(20, true) ||
    start + length !== end ||
    length > count * (46 + 768)
  )
    throw Error(unsupported)

  const data = await view(file, start, end)
  const entries: Entry[] = []
  let cursor = 0,
    total = 0
  for (let i = 0; i < count; i++) {
    const word = (offset: number) => data.getUint16(cursor + offset, true)
    const long = (offset: number) => data.getUint32(cursor + offset, true)
    if (cursor + 46 > length || long(0) !== 0x02014b50 || word(6) > 20) throw Error(unsupported)
    const flags = word(8),
      method = word(10),
      packed = long(20),
      size = long(24),
      bytes = word(28)
    const attrs = long(38)
    const next = cursor + 46 + bytes
    if (
      next > length ||
      !bytes ||
      bytes > 768 ||
      word(30) ||
      word(32) ||
      word(34) ||
      flags & ~0x806 ||
      (method !== 0 && method !== 8) ||
      attrs & 0x10 ||
      ![0, 0x8000].includes((attrs >>> 16) & 0xf000) ||
      (!method && (packed !== size || flags & 6)) ||
      (method === 8 && !packed)
    )
      throw Error(unsupported)
    total += size
    if (size > maxPart || total > maxZip) throw Error(tooLarge)
    entries.push({
      path: name(data, cursor + 46, bytes),
      local: long(42),
      count: bytes,
      flags,
      method,
      packed,
      size,
      crc: long(16),
    })
    cursor = next
  }
  if (cursor !== length) throw Error(unsupported)
  checkPaths(entries.map((item) => item.path))

  // Cover the entire payload exactly once. Compare every local header with
  // the central directory before decompressing even the checksum list.
  entries.sort((a, b) => a.local - b.local)
  cursor = 0
  for (const item of entries) {
    const payload = cursor + 30 + item.count
    if (cursor !== item.local || payload + item.packed > start) throw Error(unsupported)
    if (item.path === checksums && item.size > maxList) throw Error('SHA256SUMS 清单超过 2 MiB。')
    const header = await view(file, cursor, payload)
    if (
      header.getUint32(0, true) !== 0x04034b50 ||
      header.getUint16(4, true) > 20 ||
      header.getUint16(6, true) !== item.flags ||
      header.getUint16(8, true) !== item.method ||
      header.getUint32(14, true) !== item.crc ||
      header.getUint32(18, true) !== item.packed ||
      header.getUint32(22, true) !== item.size ||
      header.getUint16(26, true) !== item.count ||
      header.getUint16(28, true) ||
      name(header, 30, item.count) !== item.path
    )
      throw Error(unsupported)
    cursor = payload + item.packed
  }
  if (cursor !== start) throw Error(unsupported)
  return new Map(entries.map((item) => [item.path, item]))
}

const table = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let k = 0; k < 8; k++) v = v & 1 ? (v >>> 1) ^ 0xedb88320 : v >>> 1
  return v
})

function matches(bytes: Uint8Array, crc: number) {
  let value = 0xffffffff
  for (let i = 0; i < bytes.length; i++) value = (value >>> 8) ^ table[(value ^ bytes[i]) & 255]
  return ~value >>> 0 === crc
}

// Native raw DEFLATE checks stream termination. Abort the entire request if
// the true output exceeds a declared bound rather than advancing to another entry.
async function inflate(part: Blob, size: number) {
  let stream: DecompressionStream
  try {
    stream = new DecompressionStream('deflate-raw')
  } catch {
    throw Error('当前系统或浏览器不支持 ZIP 核对。')
  }
  // Limit how much input a native inflater may expand before the next JS
  // count check. Browser Blob.stream() chunks can otherwise be very large.
  const bounded = new TransformStream<Uint8Array, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      for (let start = 0; start < chunk.length; start += 8192)
        controller.enqueue(Uint8Array.from(chunk.subarray(start, start + 8192)))
    },
  })
  const reader = part.stream().pipeThrough(bounded).pipeThrough(stream).getReader()
  const bytes = new Uint8Array(size)
  let count = 0
  try {
    for (;;) {
      const next = await reader.read().catch(() => undefined)
      if (!next) return
      if (next.done) break
      if (next.value.length > size - count) {
        await reader.cancel().catch(() => {})
        throw Error('实际解压内容超过 ZIP 声明大小，已停止核对。')
      }
      bytes.set(next.value, count)
      count += next.value.length
    }
    if (count === size) return bytes
  } finally {
    reader.releaseLock()
  }
}

export async function readPart(file: Blob, item: Entry) {
  const start = item.local + 30 + item.count
  const part = file.slice(start, start + item.packed)
  const bytes = item.method === 0 ? new Uint8Array(await part.arrayBuffer()) : await inflate(part, item.size)
  if (bytes && bytes.length === item.size && matches(bytes, item.crc)) return bytes
}
