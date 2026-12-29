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

export async function saveManifest(manifest: string, images?: CopyImages) {
  if (isTauri())
    return invoke<boolean>('export_backup', {
      manifest,
      ...(images && { figures: Object.fromEntries(images) }),
    })
  const blob = await pack(manifest, async (id) => {
    const png = images?.get(id)
    return png === undefined ? database.readPdf(id) : imageBytes(png)
  })
  const url = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = url
    a.download = (images ? 'Vell-文稿-' : 'Vell-') + new Date().toISOString().slice(0, 10) + '.vell'
    a.click()
    return true
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}
