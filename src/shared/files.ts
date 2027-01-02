import { invoke, isTauri } from '@tauri-apps/api/core'

function reportExportError(reason: unknown) {
  const toast = document.createElement('div')
  toast.className = 'toast'
  toast.setAttribute('role', 'alert')
  toast.textContent = typeof reason === 'string' ? reason : '导出失败，请重试。'
  const status = document.querySelector('.workspace-status')
  if (status) status.appendChild(toast)
  else document.body.appendChild(toast)
  setTimeout(() => toast.remove(), 6000)
}

export function download(name: string, text: string, mime = 'text/plain') {
  void downloadText(name, text, mime).catch(reportExportError)
}

export async function downloadText(name: string, text: string, mime = 'text/plain') {
  await saveText(name, text, mime)
}

export async function saveText(name: string, text: string, mime = 'text/plain') {
  const filename = name.replace(/[\\/:*?"<>|]/g, '-').replace(/\p{Cc}/gu, '-')
  if (isTauri()) {
    return invoke<boolean>('export_text', { name: filename, text })
  }
  const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.download = filename
  anchor.href = url
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
  return true
}
