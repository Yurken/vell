import { verifyPng } from '../attachments/images'
import { decodeManifest, INVALID, MAX_MANIFEST, type Archive, type FileEntry } from './shared'
import type { Database } from '../workspace/storage'

const magic = new TextEncoder().encode('VELL01\n')
const MAX_BROWSER = 256 * 1024 * 1024
function browserLimit(size: number) {
  if (size > MAX_BROWSER) throw new Error('浏览器最多处理 256 MiB 备份，请使用桌面版。')
}

function hash(bytes: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.digest('SHA-256', bytes).then((buffer) => new Uint8Array(buffer))
}
function hex(bytes: Uint8Array) {
  return Array.from(bytes, (x) => x.toString(16).padStart(2, '0')).join('')
}
export async function token(raw: string) {
  return hex(await hash(new TextEncoder().encode(raw)))
}

export async function checkFile(bytes: Uint8Array<ArrayBuffer>, id: string, size: number, kind?: 'png') {
  if (kind === 'png') {
    if (size !== bytes.length || hex(await hash(bytes)) !== id) throw Error(INVALID)
    try {
      await verifyPng(bytes)
    } catch {
      throw Error(INVALID)
    }
    return
  }
  const head = new TextDecoder().decode(bytes.slice(0, 8))
  const tail = new TextDecoder().decode(bytes.slice(-4096))
  if (
    size !== bytes.length ||
    !/^%PDF-[12]\.\d/.test(head) ||
    !tail.includes('startxref') ||
    !tail.includes('%%EOF') ||
    hex(await hash(bytes)) !== id
  )
    throw new Error(INVALID)
}

// This format is shared with src-tauri/src/backup.rs. File bytes never go through JSON.
export async function pack(raw: string, read: Database['readPdf']) {
  const { files } = decodeManifest(raw)
  const content = new TextEncoder().encode(raw)
  browserLimit(files.reduce((size, f) => size + f.size, 43 + content.length))
  const length = new DataView(new ArrayBuffer(4))
  length.setUint32(0, content.length, true)
  const parts: BlobPart[] = [magic, length, await hash(content), content]
  for (const { id, size, kind } of files) {
    const pdf = new Uint8Array(await read(id))
    await checkFile(pdf, id, size, kind)
    parts.push(pdf)
  }
  return new Blob(parts, { type: 'application/octet-stream' })
}

export type Bytes = Map<string, Uint8Array<ArrayBuffer>>
export async function unpack(file: Blob): Promise<{ archive: Archive; pdfs: Bytes }> {
  browserLimit(file.size)
  const part = async (start: number, length: number) =>
    new Uint8Array(await file.slice(start, start + length).arrayBuffer())
  const header = await part(0, 43)
  if (header.length !== 43 || !magic.every((v, i) => v === header[i])) throw new Error(INVALID)
  const n = new DataView(header.buffer).getUint32(7, true)
  if (n > MAX_MANIFEST || n > file.size - 43) throw new Error(INVALID)
  const content = await part(43, n)
  if (!(await hash(content)).every((v, i) => v === header[11 + i])) throw new Error(INVALID)
  const archive = decodeManifest(new TextDecoder('utf-8', { fatal: true }).decode(content))
  const pdfs: Bytes = new Map()
  let offset = 43 + n
  for (const { id, size, kind } of archive.files) {
    const bytes = await part(offset, size)
    await checkFile(bytes, id, size, kind)
    pdfs.set(id, bytes)
    offset += size
  }
  if (offset !== file.size) throw new Error(INVALID)
  return { archive, pdfs }
}

// unpack already verified the entire archive. Stage only references belonging
// to the selected copies, never those belonging to the destination workspace.
export function selectedBytes(pdfs: Bytes, files: FileEntry[]): Bytes {
  const selected: Bytes = new Map()
  for (const { id, size } of files) {
    const bytes = pdfs.get(id)
    if (!bytes || bytes.byteLength !== size) throw new Error(INVALID)
    selected.set(id, bytes)
  }
  return selected
}

export function restoreBrowser(pdfs: Bytes, files?: FileEntry[]): Database['save'] {
  const selected = files ? selectedBytes(pdfs, files) : pdfs
  // The workspace connection is already initialized. Commit both object stores in one transaction.
  return (revision, data) =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('vell-local', 1)
      request.onerror = () => reject(request.error)
      request.onupgradeneeded = () => request.transaction?.abort()
      request.onsuccess = () => {
        const db = request.result
        const tx = db.transaction(['state', 'papers'], 'readwrite')
        db.close()
        let conflict = false
        tx.onabort = () => reject(conflict ? new Error('workspace_conflict') : tx.error)
        tx.oncomplete = () => resolve(revision + 1)
        const state = tx.objectStore('state')
        const current = state.get('workspace')
        current.onsuccess = () => {
          if ((current.result?.revision ?? 0) !== revision) {
            conflict = true
            tx.abort()
            return
          }
          try {
            for (const [id, bytes] of selected) tx.objectStore('papers').put(bytes, id)
            state.put({ revision: revision + 1, data }, 'workspace')
          } catch {
            tx.abort()
          }
        }
      }
    })
}
