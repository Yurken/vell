import { useLayoutEffect, type RefObject } from 'react'

// PDF crops arrive after the expanded result has already taken its initial height.
// Keep the row together when it fits, preserving normal scrolling for long remarks.
export function usePreviewPosition(origin: RefObject<HTMLDivElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const section = origin.current
    const row = section?.closest<HTMLElement>('.search-entry')
    const results = row?.parentElement
    if (!section || !row || !results || !open) return
    const observer = new ResizeObserver(() => {
      const bounds = results.getBoundingClientRect()
      const item = row.getBoundingClientRect()
      if (item.height <= bounds.height && item.bottom > bounds.top && item.top < bounds.bottom) {
        if (item.bottom > bounds.bottom) results.scrollTop += Math.ceil(item.bottom - bounds.bottom)
        else if (item.top < bounds.top) results.scrollTop -= Math.ceil(bounds.top - item.top)
      }
    })
    observer.observe(row)
    observer.observe(results)
    return () => observer.disconnect()
  }, [origin, open])
}
