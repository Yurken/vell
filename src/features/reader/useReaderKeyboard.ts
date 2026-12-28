import { useEffect } from 'react'
import type { ReaderProps } from './shared'
import type { FindState } from './usePdfFind'

type KeyboardState = Pick<ReaderProps, 'page' | 'onPage' | 'zoom' | 'onZoom'> & {
  find: FindState
  count: number
  previous?: number
  next?: number
  clearSelection: () => void
  pane: React.RefObject<HTMLDivElement | null>
}

export function useReaderKeyboard({
  page,
  onPage,
  zoom,
  onZoom,
  find,
  count,
  previous,
  next,
  pane,
  clearSelection,
}: KeyboardState) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || event.altKey) return
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return
      const element = event.target instanceof Element ? event.target : null
      const owner = element?.closest('.rd-root')
      if (owner && !owner.contains(pane.current)) return
      if (!owner && pane.current?.closest('.split-paper') && document.querySelectorAll('.rd-root').length > 1)
        return
      if (event.key === 'Escape') {
        clearSelection()
        if (find.open) {
          event.preventDefault()
          find.close()
          pane.current?.focus({ preventScroll: true })
        }
        return
      }
      const editable = element?.closest(
        'input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]',
      )
      if (editable && !editable.closest('.rd-root')) return
      if (event.ctrlKey || event.metaKey) {
        switch (event.key.toLowerCase()) {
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
          event.preventDefault()
          if (previous) onPage(previous)
          break
        case 'ArrowLeft':
          event.preventDefault()
          if (page > 1) onPage(page - 1)
          break
        case 'PageDown':
          event.preventDefault()
          if (next) onPage(next)
          break
        case 'ArrowRight':
          event.preventDefault()
          if (page < count) onPage(page + 1)
          break
        case 'Home':
        case 'End':
          if (!element?.closest('.rd-root')) return
          event.preventDefault()
          onPage(event.key === 'Home' ? 1 : count)
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, onPage, zoom, onZoom, find, count, previous, next, pane, clearSelection])
}
