import { useEffect } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { workspaceStore } from './useWorkspace'

const desktop = isTauri()
export function useCapture(
  enabled: boolean,
  show: (value: 'capture') => void,
  notify: (msg: string) => void,
) {
  useEffect(() => {
    function open() {
      if (document.documentElement.dataset.vellLocked) return
      const modal = document.querySelector('dialog[open]')
      if (modal?.getAttribute('aria-label') === '快速摘录') return
      if (modal) {
        notify('请先完成当前操作')
        return
      }
      show('capture')
    }
    const onKey = (e: KeyboardEvent) => {
      if (
        (!desktop || enabled) &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.code === 'KeyV' &&
        !e.isComposing &&
        !e.repeat
      ) {
        e.preventDefault()
        open()
      }
    }
    const cleanup = desktop ? listen('vell-quick-capture', open) : undefined
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      void cleanup?.then((fn) => fn())
    }
  }, [show, notify, enabled])
  useEffect(() => {
    if (!desktop) return
    let active = true
    void invoke('set_capture_shortcut', { enabled }).catch(() => {
      if (active && !enabled) {
        notify('未能注销快捷键，请重启 Vell')
        return
      }
      if (active) {
        notify('系统快捷键不可用，请在工具中打开快速摘录')
        workspaceStore.edit((w) => {
          w.desktopShortcut = false
        })
      }
    })
    return () => {
      active = false
    }
  }, [enabled, notify])
}

export async function changeShortcut(enabled: boolean) {
  await invoke('set_capture_shortcut', { enabled })
  workspaceStore.edit((w) => {
    w.desktopShortcut = enabled
  })
}
