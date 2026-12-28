import { useState } from 'react'
import { ChevronDown, ChevronUp, Minus, Plus, Search, X } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { IconButton } from '../../shared/ui'
import { clamp } from '../reader/shared'
import { usePdfPage, useReadingProgress } from '../reader/usePdfPage'
import { useReaderMark } from '../reader/useReaderSelection'
import { usePdfFind } from '../reader/usePdfFind'
import type { RetainPDF } from './useTemporaryFile'
import '../reader/reader.css'

export function PreviewSheet({
  pdf,
  retain,
  saving,
}: {
  pdf: PDFDocumentProxy
  retain: RetainPDF
  saving: boolean
}) {
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const { pane, sheet, current, issue, retry } = usePdfPage({ pdf, page, zoom, onText: () => {} })
  const find = usePdfFind(pdf, page, setPage)
  useReadingProgress(pane, current)
  const mark = useReaderMark(pane, current?.map, { paperId: 'temporary', page }, find.match)
  function move(page: number) {
    if (Number.isInteger(page)) setPage(clamp(page, 1, pdf.numPages))
  }
  return (
    <>
      <section
        className="rd-root"
        aria-label="PDF 预览"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
            e.preventDefault()
            find.show()
          }
          if (find.open && e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            find.close()
          }
        }}
      >
        <div className="rd-toolbar">
          <div>
            <IconButton label="上一页" disabled={page === 1} onClick={() => move(page - 1)}>
              <ChevronUp />
            </IconButton>
            <input
              className="rd-pagenum"
              inputMode="numeric"
              aria-label="页码"
              key={page}
              defaultValue={page}
              style={{ width: Math.max(32, String(pdf.numPages).length * 8 + 13) }}
              onFocus={(e) => e.target.select()}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter') e.currentTarget.blur()
              }}
              onBlur={(e) => {
                const value = Number(e.currentTarget.value)
                e.currentTarget.value = String(page)
                if (value > 0) move(value)
              }}
            />
            <span className="rd-count">/ {pdf.numPages}</span>
            <IconButton label="下一页" disabled={page === pdf.numPages} onClick={() => move(page + 1)}>
              <ChevronDown />
            </IconButton>
          </div>
          <div>
            <IconButton label="缩小" disabled={zoom <= 50} onClick={() => setZoom(zoom - 10)}>
              <Minus />
            </IconButton>
            <button className="rd-scale" title="适合窗口宽度" onClick={() => setZoom(100)}>
              {zoom}%
            </button>
            <IconButton label="放大" disabled={zoom >= 300} onClick={() => setZoom(zoom + 10)}>
              <Plus />
            </IconButton>
          </div>
          <div>
            <IconButton label="查找文内文字" onClick={find.open ? find.close : find.show}>
              <Search />
            </IconButton>
          </div>
        </div>
        {find.open && (
          <div className="rd-find">
            <input
              ref={find.input}
              type="search"
              aria-label="查找原文"
              placeholder="查找原文"
              value={find.query}
              onChange={(e) => find.change(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter') find.step(e.shiftKey ? -1 : 1)
              }}
            />
            <span role="status">{find.status}</span>
            <IconButton label="上一处" disabled={!find.match} onClick={() => find.step(-1)}>
              <ChevronUp />
            </IconButton>
            <IconButton label="下一处" disabled={!find.match} onClick={() => find.step(1)}>
              <ChevronDown />
            </IconButton>
            <IconButton label="关闭查找" onClick={find.close}>
              <X />
            </IconButton>
          </div>
        )}
        <div className="rd-viewport">
          <div ref={pane} className="rd-pane" tabIndex={0} aria-label={'第 ' + page + ' 页'}>
            <div className="rd-sheet" style={{ visibility: current ? 'visible' : 'hidden' }}>
              <div className="rd-page" ref={sheet} />
              {mark && (
                <div className="rd-marks" aria-hidden>
                  {mark.rects.map((rect, i) => (
                    <span key={i} style={rect} />
                  ))}
                </div>
              )}
            </div>
          </div>
          {issue ? (
            <div className="rd-status" role="alert">
              {issue}
              <button className="btn" onClick={retry}>
                重试
              </button>
            </div>
          ) : (
            !current && (
              <div className="rd-status" role="status">
                正在显示第 {page} 页…
              </div>
            )
          )}
        </div>
      </section>
      <div className="actions">
        <button className="btn primary" disabled={saving} onClick={() => void retain({ page, zoom })}>
          <Plus />
          {saving ? '正在导入…' : '保留到项目'}
        </button>
      </div>
    </>
  )
}
