import { invoke, isTauri } from '@tauri-apps/api/core'
import type { Attachment } from '../../shared/model'
import { database } from '../workspace/storage'
import { importOne } from '../workspace/usePapers'
import { normalizeImage, MAX_IMAGE, pngSize, renderedPng, verifyPng } from './images'

export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
}
export async function importAttachment(file: File): Promise<Attachment> {
  const name = file.name.replace(/[/\\:\p{Cc}]/gu, '-').trim()
  if (/\.pdf$/i.test(name)) {
    const { id, size } = await importOne(file)
    return { id, name, size, kind: 'pdf' }
  }
  if (!/\.(png|jpe?g)$/i.test(name)) throw Error('请选择 PNG、JPEG 或 PDF 文件。')
  if (file.size > MAX_IMAGE) throw Error('图片不能超过 16 MiB。')
  const bytes = await normalizeImage(new Uint8Array(await file.arrayBuffer()))
  return storeRenderedPng(name.replace(/\.(png|jpe?g)$/i, '') + '.png', bytes)
}

// For PNGs rendered by our canvases. User-supplied images must first go through normalizeImage.
export async function storeRenderedPng(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<Attachment> {
  const id = await digest(bytes)
  if (isTauri()) await invoke('store_image', bytes, { headers: { 'x-vell-id': id } })
  else await database.storePdf(id, bytes)
  return { id, name, size: bytes.length, kind: 'png' }
}
export async function readAttachment(file: Attachment): Promise<Uint8Array<ArrayBuffer>> {
  const bytes =
    file.kind === 'png' && isTauri()
      ? new Uint8Array(await invoke<ArrayBuffer>('read_image', { id: file.id }))
      : new Uint8Array(await database.readPdf(file.id))
  if (bytes.length !== file.size || (await digest(bytes)) !== file.id)
    throw Error('附件校验失败，请重新选择文件。')
  if (file.kind === 'png') await verifyPng(bytes)
  else if (file.kind !== 'pdf' || !new TextDecoder().decode(bytes.subarray(0, 8)).startsWith('%PDF-'))
    throw Error('PDF 无效。')
  return bytes
}
export async function saveAttachment(file: Attachment) {
  const bytes = await readAttachment(file)
  if (isTauri()) {
    await invoke('export_package', bytes, { headers: { 'x-vell-format': file.kind } })
    return
  }
  const a = document.createElement('a')
  a.download = file.name
  a.href = URL.createObjectURL(
    new Blob([bytes], { type: file.kind === 'pdf' ? 'application/pdf' : 'image/png' }),
  )
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export async function imageFigure(file: Attachment) {
  if (file.kind !== 'png') throw Error('插图格式无效。')
  const bytes = await readAttachment(file)
  const { width, height } = pngSize(bytes)
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('无法读取插图。'))
    reader.readAsDataURL(renderedPng(bytes))
  })
  return { data, width, height }
}
