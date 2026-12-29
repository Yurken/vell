import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useLayoutEffect } from 'react'
import './windowChrome.css'

const macDesktop = isTauri() && /Mac/.test(navigator.platform)

// Tauri checks the event target itself. Never mark tabs or button contents as draggable.
export const dragRegion = macDesktop ? { 'data-tauri-drag-region': '' } : {}

export function useWindowChrome() {
  useLayoutEffect(() => {
    if (!macDesktop) return
    const root = document.documentElement
    const current = getCurrentWindow()
    root.dataset.macos = 'windowed'
    let request = 0
    let timer: number
    let settled: number

    async function sync() {
      const id = ++request
      const fullscreen = await current.isFullscreen().catch(() => false)
      if (id === request) root.dataset.macos = fullscreen ? 'fullscreen' : 'windowed'
    }
    function resized() {
      window.clearTimeout(timer)
      window.clearTimeout(settled)
      timer = window.setTimeout(sync, 80)
      // AppKit can finish leaving full screen after the last WebView resize.
      settled = window.setTimeout(sync, 700)
    }

    void sync()
    window.addEventListener('resize', resized)
    return () => {
      request++
      window.clearTimeout(timer)
      window.clearTimeout(settled)
      window.removeEventListener('resize', resized)
      delete root.dataset.macos
    }
  }, [])
}
