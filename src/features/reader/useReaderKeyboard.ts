import { useEffect } from 'react'
import type { ReaderProps } from './shared'
import type { FindState } from './usePdfFind'

type KeyboardState = Pick<ReaderProps, 'page' | 'onPage' | 'zoom' | 'onZoom'> & {
  find: FindState
  count: number
  rowHeight: number
  clearSelection: () => boolean
  closeTool?: () => void
  undoAnnotation?: () => void
  pane: React.RefObject<HTMLDivElement | null>
}

export function useReaderKeyboard({
  page,
  onPage,
  zoom,
  onZoom,
  find,
  count,
  rowHeight,
  pane,
  clearSelection,
  closeTool,
  undoAnnotation,
}: KeyboardState) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || event.altKey) return
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return
      const element = event.target instanceof Element ? event.target : null
      if (element?.closest('.task-panel')) return
      const owner = element?.closest('.rd-root')
      if (owner && !owner.contains(pane.current)) return
      if (!owner && pane.current?.closest('.split-paper') && document.querySelectorAll('.rd-root').length > 1)
        return
      const editable = element?.closest(
        'input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]',
      )
      if (editable && !owner) return
      if (event.key === 'Escape') {
        if (event.repeat) return
        if (find.open) {
          event.preventDefault()
          find.close()
          pane.current?.focus({ preventScroll: true })
        } else if (closeTool) {
          event.preventDefault()
          closeTool()
          pane.current?.focus({ preventScroll: true })
        } else if (clearSelection()) event.preventDefault()
        return
      }
      if (event.ctrlKey || event.metaKey) {
        switch (event.key.toLowerCase()) {
          case 'z':
            if (!owner || editable || !undoAnnotation || event.shiftKey || (event.ctrlKey && event.metaKey))
              return
            event.preventDefault()
            if (!event.repeat) undoAnnotation()
            break
          case 'f':
            event.preventDefault()
            find.show()
            break
          case '+':
          case '=':
            event.preventDefault()
            onZoom(Math.min(300, zoom + 10))
            break
          case '-':
            event.preventDefault()
            onZoom(Math.max(50, zoom - 10))
            break
          case '0':
            event.preventDefault()
            onZoom(100)
            break
        }
        return
      }
      if (editable || event.shiftKey || element?.closest('[role="menu"]')) return
      switch (event.key) {
        case 'PageUp':
        case 'PageDown': {
          const host = pane.current
          if (!host) return
          event.preventDefault()
          const step = Math.min(host.clientHeight * 0.9, rowHeight)
          host.scrollTop += event.key === 'PageUp' ? -step : step
          break
        }
        case 'ArrowLeft':
          event.preventDefault()
          if (page > 1) onPage(page - 1)
          break
        case 'ArrowRight':
          event.preventDefault()
          if (page < count) onPage(page + 1)
          break
        case 'Home':
        case 'End':
          if (!element?.closest('.rd-root') || !pane.current) return
          event.preventDefault()
          pane.current.scrollTop = event.key === 'Home' ? 0 : pane.current.scrollHeight
          break
      }
    }
    // Let focused controls handle keys first, then the reader, then the workspace on window.
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [page, onPage, zoom, onZoom, find, count, rowHeight, pane, clearSelection, closeTool, undoAnnotation])
}
