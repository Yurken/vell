import { invoke, isTauri } from '@tauri-apps/api/core'
import { safeName } from './shared'

export async function savePackage(
  format: 'pptx' | 'zip' | 'pdf' | 'docx' | 'png',
  data: Uint8Array,
  name: string,
  response?: { round: number; partial: boolean },
) {
  if (isTauri()) {
    const headers: Record<string, string> = { 'x-vell-format': format }
    if (format === 'docx' && response)
      headers['x-vell-response'] = (response.partial ? 'partial-' : 'full-') + response.round
    return invoke<boolean>('export_package', data, { headers })
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([new Uint8Array(data)]))
  a.download = safeName(name) + '.' + format
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  return true
}

export async function downloadPackage(...args: Parameters<typeof savePackage>) {
  await savePackage(...args)
}
