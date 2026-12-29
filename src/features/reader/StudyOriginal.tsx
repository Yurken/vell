import { useLayoutEffect, useMemo, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { IconButton } from '../../shared/ui'
import { usePageWidth, useSheet } from './usePdfPage'
import type { ReaderProps } from './shared'
import { useReaderMark, useTextSelection } from './useReaderSelection'

type Props = Partial<Pick<ReaderProps, 'paperId' | 'onMore' | 'focus'>> & {
  pdf: PDFDocumentProxy
  page: number
}
export function StudyOriginal({ pdf, page, paperId = '', onMore, focus }: Props) {
  const [zoom, setZoom] = useState(100)
  const { ref, width } = usePageWidth()
  const { sheet, current, issue, retry } = useSheet({ pdf, page, zoom, width, paired: false })
  const mark = useReaderMark(ref, current?.map, { paperId, page, focus })
  // Register the PDF text layer only. The generated comparison pane cannot
  // supply a quote, even when the selection crosses the two panes.
  const maps = useMemo(
    () => new Map(onMore && paperId && current ? [[page, current.map]] : []),
    [onMore, paperId, current, page],
  )
  const { popup, clearSelection } = useTextSelection(paperId, maps)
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
          {!!mark?.rects.length && (
            <div className="rd-marks" aria-hidden>
              {mark.rects.map((r, i) => (
                <span key={i} style={r} />
              ))}
            </div>
          )}
        </div>
      </div>
      {onMore && popup && (
        <div
          className="rd-popup"
          role="group"
          aria-label="选区操作"
          onMouseDown={(event) => event.preventDefault()}
          style={{ left: popup.x, top: popup.y }}
        >
          <button
            type="button"
            aria-label="更多选区操作"
            onClick={() => {
              clearSelection()
              onMore(popup.source)
            }}
          >
            处理选区
          </button>
        </div>
      )}
    </div>
  )
}
