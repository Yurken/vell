import { invoke, isTauri } from '@tauri-apps/api/core'
import { database } from '../workspace/storage'
import { pack } from './archive'

// A manuscript may include cropped PDF figures that are not in the library.
// Keep derivatives in memory until the save dialog closes, even on cancellation.
export type CopyImages = ReadonlyMap<string, string>
export function imageBytes(encoded: string) {
  const raw = atob(encoded)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function fileLabel(title: string) {
  const text = title
    .normalize('NFC')
    .replace(/\.vell$/i, '')
    .replace(/[\\/:*?"<>|\p{Cc}\p{Cf}]+/gu, '-')
  const label = Array.from(text.replace(/\s+/gu, ' ').trim()).slice(0, 50).join('')
  return label.replace(/^[.\s-]+|[.\s-]+$/gu, '') || '文稿'
}

export async function saveManifest(manifest: string, images?: CopyImages, title = '') {
  const label = images ? fileLabel(title) : undefined
  if (isTauri())
    return invoke<boolean>('export_backup', {
      manifest,
      ...(images && { figures: Object.fromEntries(images), label }),
    })
  const blob = await pack(manifest, async (id) => {
    const png = images?.get(id)
    return png === undefined ? database.readPdf(id) : imageBytes(png)
  })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = 'Vell-' + (label || new Date().toISOString().slice(0, 10)) + '.vell'
    a.click()
    return true
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}
