import { guardDraftNavigation } from '../../shared/useDialogDraft'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { mayCapture, useCaptureShortcut } from './useCaptureShortcut'
import { selectedText, externalText, type QuickSelection } from './quickSelection'
import { useLatest } from '../../shared/useLatest'
import { useSelectionRevocation } from '../../shared/useSelectionRevocation'

const desktop = isTauri()
export function useCapture(
  enabled: boolean,
  selection: boolean,
  visible: boolean,
  show: (value: 'capture' | undefined) => void,
  notify: (msg: string) => void,
) {
  const [seed, setSeed] = useState<QuickSelection>()
  const opening = useRef<'local' | 'external' | undefined>(undefined)
  const state = useLatest({ enabled, selection, visible })
  useCaptureShortcut(enabled, selection, notify)
  function clear() {
    opening.current = undefined
    setSeed(undefined)
  }
  useLayoutEffect(() => {
    if (!visible) clear()
  }, [visible])
  useSelectionRevocation(() => {
    if (opening.current === 'external') {
      clear()
      show(undefined)
    }
  })
  useEffect(() => {
    let listening = true
    function open(reader: boolean, payload?: unknown) {
      if (
        !listening ||
        document.documentElement.dataset.vellLocked ||
        state.current.visible ||
        opening.current
      )
        return
      const modal = document.querySelector('dialog[open]')
      if (modal) {
        notify('请先完成当前操作')
        return
      }
      const { enabled, selection } = state.current
      if (reader && desktop && (!enabled || !mayCapture(false))) return
      if (guardDraftNavigation()) return
      const value = reader ? selectedText() : externalText(payload, enabled && selection && mayCapture(true))
      opening.current = value?.external ? 'external' : 'local'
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
    const cleanup = desktop
      ? [
          listen<string>('vell-quick-capture', (e) => open(false, e.payload)),
          listen('vell-reader-capture', () => open(true)),
        ]
      : []
    window.addEventListener('keydown', onKey)
    for (const job of cleanup)
      void job.catch(() => {
        if (listening) notify('无法接收系统快捷键，请在工具中打开快速摘录。')
      })
    return () => {
      listening = false
      window.removeEventListener('keydown', onKey)
      for (const job of cleanup) void job.then((fn) => fn()).catch(() => {})
    }
  }, [show, notify, state])
  return { seed, clear }
}
