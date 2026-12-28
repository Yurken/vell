import { invoke, isTauri } from '@tauri-apps/api/core'
import { safeName } from './shared'

export async function downloadPackage(
  format: 'pptx' | 'zip' | 'pdf' | 'docx',
  data: Uint8Array,
  name: string,
) {
  if (isTauri()) {
    await invoke('export_package', data, { headers: { 'x-vell-format': format } })
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([new Uint8Array(data)]))
  a.download = safeName(name) + '.' + format
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
