import { useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { PreviewToolbar } from './PreviewToolbar'
import type { Source } from '../../shared/model'
import { clamp } from '../reader/shared'
import { usePdfPage, useReadingProgress } from '../reader/usePdfPage'
import { useReaderMark, useTextSelection } from '../reader/useReaderSelection'
import { usePdfFind } from '../reader/usePdfFind'
import type { TemporaryReading } from './useTemporaryReading'
import { ExcerptReview } from './ExcerptReview'
import { excerptKey, type Excerpt } from './excerpts'
import { DrawingSurface } from '../reader/DrawingSurface'
import { TemporaryOcr } from './TemporaryOcr'
import '../reader/reader.css'

export function PreviewSheet({
  pdf,
  reading,
  destination,
  blocked,
}: {
  pdf: PDFDocumentProxy
  reading: TemporaryReading
  destination: string
  blocked: boolean
}) {
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const { items, add, translate, saving, retain } = reading
  const paperId = reading.opened!.id
  const [review, show] = useState(false)
  const [checked, select] = useState(new Set<Excerpt>())
  const [focus, locate] = useState<Source>()
  const [drawing, draw] = useState(false)
  const { pane, sheet, current, issue, retry } = usePdfPage({ pdf, page, zoom, onText: () => {} })
  const find = usePdfFind(pdf, page, setPage)
  useReadingProgress(pane, current)
  const mark = useReaderMark(pane, current?.map, { paperId, page, focus }, find.match)
  const { popup, clearSelection } = useTextSelection(paperId, page, setPage, current?.map)
  function move(page: number) {
    locate(undefined)
    if (Number.isInteger(page)) setPage(clamp(page, 1, pdf.numPages))
  }
  return (
    <>
      <section
        className="rd-root"
        aria-label="PDF 预览"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (drawing && e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            draw(false)
            return
          }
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
        <PreviewToolbar {...{ page, zoom, move, setZoom, find }} total={pdf.numPages} />
        <div className="rd-viewport">
          <div ref={pane} className="rd-pane" tabIndex={0} aria-label={'第 ' + page + ' 页'}>
            <div className="rd-sheet" style={{ visibility: current ? 'visible' : 'hidden' }}>
              <div className="rd-page" ref={sheet} />
              {drawing && current && !saving && (
                <DrawingSurface
                  key={page}
                  color="blue"
                  draw="area"
                  onFrame={(rect) => {
                    draw(false)
                    reading.recognize({ paperId, page, quote: '', rect })
                  }}
                />
              )}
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
        {popup && !issue && !saving && !drawing && (
          <div
            className="rd-popup"
            role="group"
            aria-label="选区操作"
            onMouseDown={(e) => e.preventDefault()}
            style={{ left: popup.x, top: popup.y }}
          >
            {items.some((item) => excerptKey(item) === excerptKey({ source: popup.source })) ? (
              <button
                onClick={() => {
                  clearSelection()
                  show(true)
                }}
              >
                已摘录
              </button>
            ) : (
              <button
                onClick={() => {
                  add({ source: popup.source })
                  clearSelection()
                }}
              >
                摘录
              </button>
            )}
            <button
              onClick={() => {
                translate(popup.source)
                clearSelection()
              }}
            >
              翻译
            </button>
          </div>
        )}
      </section>
      <div className="actions">
        {isTauri() && (
          <button
            className="btn"
            disabled={!current || saving}
            aria-pressed={drawing}
            onClick={() => {
              clearSelection()
              draw(!drawing)
              if (!drawing) pane.current?.focus({ preventScroll: true })
            }}
          >
            {drawing ? '取消框选' : '框选识字'}
          </button>
        )}
        {current?.problem && (
          <span role="status" className="fill muted">
            {current.problem}
          </span>
        )}
        {!!items.length && (
          <button className="btn" onClick={() => show(true)} disabled={saving}>
            临时摘录 · {items.length}
          </button>
        )}
        <button
          className="btn primary"
          disabled={saving || blocked}
          onClick={() => (items.length ? show(true) : void retain({ page, zoom }))}
        >
          <Plus />
          {saving ? '正在导入…' : '保留到项目'}
        </button>
      </div>
      {reading.ocr && (
        <TemporaryOcr
          source={reading.ocr}
          pdf={pdf}
          map={current?.map}
          add={add}
          close={() => reading.recognize(undefined)}
        />
      )}
      {review && (
        <ExcerptReview
          items={items}
          selected={checked}
          set={select}
          blocked={blocked}
          destination={destination}
          back={() => show(false)}
          locate={(source) => {
            show(false)
            find.close()
            setPage(source.page)
            locate(source)
          }}
          retain={(chosen) => {
            show(false)
            void retain({ page, zoom }, { id: paperId, pdf, items: chosen })
          }}
        />
      )}
    </>
  )
}
