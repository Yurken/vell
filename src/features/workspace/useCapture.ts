import { useEffect, useState } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { workspaceStore } from './useWorkspace'
import { selectedText, externalText, type QuickSelection } from './quickSelection'
import { useLatest } from '../../shared/useLatest'

const desktop = isTauri()
export function useCapture(
  enabled: boolean,
  selection: boolean,
  visible: boolean,
  show: (value: 'capture' | undefined) => void,
  notify: (msg: string) => void,
) {
  const [seed, setSeed] = useState<QuickSelection>()
  const state = useLatest({ enabled, selection, visible, seed })
  useEffect(() => {
    let listening = true
    function open(reader: boolean, payload?: unknown) {
      if (!listening || document.documentElement.dataset.vellLocked || state.current.visible) return
      const modal = document.querySelector('dialog[open]')
      if (modal) {
        notify('请先完成当前操作')
        return
      }
      const { enabled, selection } = state.current
      if (reader && desktop && !enabled) return
      const value = reader ? selectedText() : externalText(payload, enabled && selection)
      setSeed(value)
      show('capture')
    }
    const onKey = (e: KeyboardEvent) => {
      if (
        !desktop &&
        e.altKey &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        e.code === 'KeyV' &&
        !e.isComposing &&
        !e.repeat
      ) {
        e.preventDefault()
        open(true)
      }
    }
    const clearExternal = () => {
      if (state.current.visible && state.current.seed?.external) {
        setSeed(undefined)
        show(undefined)
      }
    }
    const cleanup = desktop
      ? [
          listen<string>('vell-quick-capture', (e) => open(false, e.payload)),
          listen('vell-reader-capture', () => open(true)),
        ]
      : []
    window.addEventListener('keydown', onKey)
    window.addEventListener('vell-cover', clearExternal)
    return () => {
      listening = false
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('vell-cover', clearExternal)
      for (const job of cleanup) void job.then((fn) => fn())
    }
  }, [show, notify, state])
  useEffect(() => {
    if (!visible) setSeed(undefined)
  }, [visible])
  useEffect(() => {
    if (!desktop) return
    let active = true
    void invoke('set_capture_shortcut', { enabled, selection: enabled && selection }).catch(() => {
      if (active && !enabled) {
        notify('未能注销快捷键，请重启 Vell')
        return
      }
      if (active) {
        notify('系统快捷键不可用，请在工具中打开快速摘录')
        workspaceStore.edit((w) => {
          w.desktopShortcut = false
          w.selectionShortcut = false
        })
      }
    })
    return () => {
      active = false
    }
  }, [enabled, selection, notify])
  return { seed, clear: () => setSeed(undefined) }
}

export async function changeShortcut(enabled: boolean, selection = false) {
  await invoke('set_capture_shortcut', { enabled, selection: enabled && selection })
  workspaceStore.edit((w) => {
    w.desktopShortcut = enabled
    w.selectionShortcut = enabled && selection
  })
}
