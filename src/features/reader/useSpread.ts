import { useEffect, useLayoutEffect } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { pageLayout } from './spread'
import { useLatest } from '../../shared/useLatest'
import { usePageWidth, useSheet, useReadingProgress } from './usePdfPage'
import type { ReaderProps } from './shared'

export function useSpread(pdf: PDFDocumentProxy, props: ReaderProps) {
  const { page, zoom, spread, onText, scroll, onScrollChange } = props
  const { ref: pane, width } = usePageWidth()
  const layout = pageLayout(page, pdf.numPages, width, spread)
  const size = { width: layout.width, paired: layout.paired }
  const left = useSheet({ pdf, zoom, page: layout.first, ...size })
  const right = useSheet({ pdf, zoom, page: layout.second, ...size })
  const active = page === layout.first ? left : right
  const { current } = active
  const provide = useLatest(onText)
  useEffect(() => {
    provide.current(current?.map.text ?? '')
  }, [provide, page, current])
  const settled = (!layout.second || right.current || right.issue) && (left.current || left.issue)
  // Clicking the other half must preserve the viewport during a drag.
  useReadingProgress(pane, settled ? (left.current ?? right.current) : null, scroll, onScrollChange)
  useLayoutEffect(() => {
    const host = pane.current
    if (!host || !current) return
    if (!layout.paired) {
      if (zoom <= 100) host.scrollLeft = 0
      return
    }
    const rect = current.map.layer.parentElement?.getBoundingClientRect()
    const view = host.getBoundingClientRect()
    if (rect && (rect.left >= view.right || rect.right <= view.left)) host.scrollLeft += rect.left - view.left
  }, [pane, current, layout.paired, zoom, settled])
  return { pane, layout, left, right, active, settled }
}
