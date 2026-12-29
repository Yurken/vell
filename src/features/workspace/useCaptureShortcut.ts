import { invoke, isTauri } from '@tauri-apps/api/core'
import { useLayoutEffect, useRef, useState } from 'react'
import { workspaceStore } from './useWorkspace'

type Registration = {
  enabled: boolean
  selection: boolean
  ready: boolean
  task: Promise<void>
}

// Registration belongs to the desktop window, not to the project or dialog.
// A delayed response must never restore an older grant.
let current: Registration | undefined
const revoke = () => window.dispatchEvent(new Event('vell-revoke-selection'))
export function mayCapture(external: boolean) {
  return !!(current?.ready && current.enabled && (!external || current.selection))
}

function register(enabled: boolean, selection: boolean) {
  if (current?.enabled === enabled && current.selection === selection) return current
  const next = {
    enabled,
    selection,
    ready: false,
    task: invoke<void>('set_capture_shortcut', { enabled, selection }).then(() => {
      next.ready = true
    }),
  }
  current = next
  return next
}

function persist(enabled: boolean, selection: boolean) {
  const saved = workspaceStore.get().data
  if (!saved || (!!saved.desktopShortcut === enabled && !!saved.selectionShortcut === selection)) return
  workspaceStore.edit((w) => {
    w.desktopShortcut = enabled
    w.selectionShortcut = selection
  })
}

function failed(request: Registration) {
  current = undefined
  revoke()
  persist(false, false)
  return request.enabled
    ? '系统快捷键不可用，请检查是否已被其他应用占用。'
    : '未能注销系统快捷键，已停止接收选区，请退出 Vell 后重试。'
}

export function useCaptureShortcut(enabled: boolean, selection: boolean, notify: (s: string) => void) {
  const previous = useRef({ enabled, selection })
  useLayoutEffect(() => {
    const last = previous.current
    previous.current = { enabled, selection }
    if ((last.enabled && !enabled) || (last.selection && !selection)) revoke()
    if (!isTauri()) return
    const request = register(enabled, enabled && selection)
    let active = true
    void request.task.catch(() => {
      if (active && request === current) notify(failed(request))
    })
    return () => {
      active = false
    }
  }, [enabled, selection, notify])
}

export function useShortcutSettings() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function change(enabled: boolean, selection: boolean) {
    if (pending) return
    setPending(true)
    setError('')
    const request = register(enabled, enabled && selection)
    if (!request.selection) revoke()
    try {
      await request.task
      if (request === current) persist(request.enabled, request.selection)
    } catch {
      if (request === current) setError(failed(request))
    } finally {
      setPending(false)
    }
  }
  return { pending, error, change }
}
