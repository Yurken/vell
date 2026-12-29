import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

const desktop = isTauri()

function closePanel(child: Window) {
  if (child.closed) return
  if (desktop) void invoke('close_side_panel').catch(() => child.close())
  else child.close()
}

// about:blank inherits the opener's origin. Only styles are shared, never a second
// application entry point, database connection or assistant session.
function shareStyles(target: Document) {
  const copies = new Map<Element, Element>()
  function sync() {
    target.documentElement.lang = document.documentElement.lang
    target.documentElement.dataset.theme = document.documentElement.dataset.theme ?? 'light'
    for (const [source, copy] of copies) {
      if (!source.isConnected) {
        copy.remove()
        copies.delete(source)
      }
    }
    for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
      const previous = copies.get(node)
      if (previous && previous.isEqualNode(node)) continue
      const copy = target.importNode(node, true)
      if (previous) previous.replaceWith(copy)
      else target.head.append(copy)
      copies.set(node, copy)
    }
  }
  sync()
  const observer = new MutationObserver(sync)
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] })
  observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  return () => observer.disconnect()
}

export function usePanelWindow() {
  const [popup, setPopup] = useState<Window>()
  const current = useRef<Window | null>(null)
  const dock = useCallback(() => {
    const child = current.current
    if (!child) return
    current.current = null
    setPopup(undefined)
    closePanel(child)
  }, [])

  async function detach(notify: (message: string) => void) {
    if (document.documentElement.dataset.vellLocked) return
    if (current.current && !current.current.closed) return current.current.focus()
    const height = Math.min(810, Math.max(480, window.innerHeight))
    const left = Math.round(window.screenX + Math.max(0, window.outerWidth - 440))
    const top = Math.round(window.screenY + 32)
    try {
      const child = window.open(
        'about:blank',
        '_blank',
        `popup=yes,resizable=yes,width=420,height=${height},left=${left},top=${top}`,
      )
      if (child && !child.closed) {
        current.current = child
        // WebView2 can finish attaching its new window asynchronously.
        for (let i = 0; i < 40; i++) {
          if (current.current !== child) return
          if (child.closed || document.documentElement.dataset.vellLocked) break
          if (child.document?.body) {
            setPopup(child)
            return
          }
          await new Promise((resolve) => window.setTimeout(resolve, 50))
        }
      }
    } catch {
      // Keep the existing panel usable if this WebView can't open an owned window.
    }
    dock()
    notify('未能打开独立窗口，请检查窗口权限。')
  }

  useLayoutEffect(() => {
    if (!popup) return
    const target = popup.document
    target.title = 'Vell'
    target.documentElement.dataset.panelWindow = ''
    const stop = shareStyles(target)
    const closed = () => {
      if (current.current !== popup) return
      current.current = null
      setPopup(undefined)
    }
    const cover = () => {
      target.documentElement.dataset.vellLocked = 'true'
      target.getSelection()?.removeAllRanges()
      dock()
    }
    const off = desktop ? listen('vell-panel-closed', closed).catch(() => undefined) : undefined
    popup.addEventListener('pagehide', closed)
    window.addEventListener('vell-cover', cover)
    window.addEventListener('pagehide', dock)
    // Some window managers destroy the WebView without sending pagehide.
    const timer = window.setInterval(() => {
      if (popup.closed) closed()
    }, 500)
    return () => {
      stop()
      window.clearInterval(timer)
      window.removeEventListener('pagehide', dock)
      window.removeEventListener('vell-cover', cover)
      popup.removeEventListener('pagehide', closed)
      void off?.then((remove) => remove?.())
      if (current.current === popup) {
        current.current = null
        closePanel(popup)
      }
    }
  }, [popup, dock])
  return { popup, detach, dock }
}
