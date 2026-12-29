import { invoke, isTauri } from '@tauri-apps/api/core'
import { database } from './storage'

type ImportedPdf = { id: string; name: string; size: number }
const maxPdf = 128 * 1024 * 1024
const mismatch = 'PDF 校验失败，请重新导入原文件。'

function checkId(id: string) {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw Error('文献标识无效。')
}

export async function checkedId(bytes: Uint8Array, size: number, expectedId?: string) {
  if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) || bytes.length !== size)
    throw Error(mismatch)
  if (size > maxPdf) throw Error('单份 PDF 不能超过 128 MiB')
  const head = new TextDecoder().decode(bytes.subarray(0, 10))
  const tail = new TextDecoder().decode(bytes.subarray(-4096))
  if (!/^%PDF-[12]\.\d/.test(head) || !tail.includes('startxref') || !tail.includes('%%EOF'))
    throw Error('文件不是有效的 PDF')
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  const id = Array.from(hash, (v) => v.toString(16).padStart(2, '0')).join('')
  if (expectedId !== undefined && expectedId !== id) throw Error(mismatch)
  return id
}

export async function importOne(file: File | string, expectedId?: string): Promise<ImportedPdf> {
  if (expectedId !== undefined) checkId(expectedId)
  if (typeof file === 'string') {
    const input = expectedId === undefined ? { path: file } : { path: file, expectedId }
    const result = await invoke<ImportedPdf>('import_pdf', input)
    if (expectedId !== undefined && result.id !== expectedId) throw Error(mismatch)
    return result
  }
  if (expectedId !== undefined && (/[/\\\p{Cc}]/u.test(file.name) || !/\.pdf$/i.test(file.name)))
    throw Error('请重新选择或拖入 PDF。')
  if (file.size > maxPdf) throw Error('单份 PDF 不能超过 128 MiB')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const id = await checkedId(bytes, file.size, expectedId)
  await database.storePdf(id, bytes)
  return { id, name: file.name, size: bytes.length }
}

// Verify bytes at their current storage location. A reference in another
// project alone does not establish that the local copy is still readable.
export async function verifyOriginal(id: string, size: number): Promise<void> {
  checkId(id)
  if (!Number.isSafeInteger(size) || size <= 0 || size > maxPdf) throw Error(mismatch)
  if (isTauri()) return invoke<void>('verify_pdf', { id, size })
  await checkedId(await database.readPdf(id), size, id)
}
