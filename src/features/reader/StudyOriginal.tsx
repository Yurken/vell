import { useLayoutEffect, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { IconButton } from '../../shared/ui'
import { usePageWidth, useSheet } from './usePdfPage'

export function StudyOriginal({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const [zoom, setZoom] = useState(100)
  const { ref, width } = usePageWidth()
  const { sheet, current, issue, retry } = useSheet({ pdf, page, zoom, width, paired: false })
  useLayoutEffect(() => {
    if (ref.current) {
      ref.current.scrollTop = 0
      ref.current.scrollLeft = 0
    }
  }, [page, ref])
  return (
    <div className="rd-study-source">
      <div className="row">
        <strong className="fill">原文 · 第 {page} 页</strong>
        <IconButton label="缩小原文" disabled={zoom <= 75} onClick={() => setZoom(zoom - 25)}>
          <Minus />
        </IconButton>
        <button className="rd-scale" title="适合窗口宽度" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <IconButton label="放大原文" disabled={zoom >= 225} onClick={() => setZoom(zoom + 25)}>
          <Plus />
        </IconButton>
      </div>
      <div
        className="rd-study-pdf"
        ref={ref}
        aria-label={'来源页 · 第 ' + page + ' 页'}
        aria-busy={!current && !issue}
        tabIndex={0}
      >
        {issue ? (
          <div className="empty" role="alert">
            {issue}
            <button className="btn" onClick={retry}>
              重试
            </button>
          </div>
        ) : (
          !current && (
            <div className="empty" role="status">
              读取中…
            </div>
          )
        )}
        <div className="rd-sheet" hidden={!current || !!issue}>
          <div ref={sheet} className="rd-page" />
        </div>
      </div>
    </div>
  )
}
