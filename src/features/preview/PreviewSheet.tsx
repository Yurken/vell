import { useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { Plus } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { PreviewToolbar } from './PreviewToolbar'
import type { Source } from '../../shared/model'
import { clamp } from '../reader/shared'
import { useSpread } from '../reader/useSpread'
import { ReaderSheets } from '../reader/ReaderSheets'
import { useReaderHighlights } from '../reader/useReaderHighlights'
import { useTextSelection } from '../reader/useReaderSelection'
import { usePdfFind } from '../reader/usePdfFind'
import type { TemporaryReading } from './useTemporaryReading'
import { ExcerptReview } from './ExcerptReview'
import { excerptKey, type Excerpt } from './excerpts'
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
  const spread = useSpread(pdf, { page, zoom, onZoom: setZoom, onScrollChange: setPage })
  const { current, pane } = spread
  const find = usePdfFind(pdf, page, setPage)
  const { marks } = useReaderHighlights(spread, { paperId, focus }, find)
  const { popup, clearSelection } = useTextSelection(paperId, spread.maps, spread.activate)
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
        <ReaderSheets
          spread={spread}
          paperId={paperId}
          marks={marks}
          onFrame={
            drawing && !saving
              ? (source) => {
                  draw(false)
                  reading.recognize(source)
                }
              : undefined
          }
        />
        {popup && !saving && !drawing && (
          <div
            className="rd-popup"
            role="group"
            aria-label="选区操作"
            onMouseDown={(e) => e.preventDefault()}
            style={{ left: popup.x, top: popup.y }}
          >
            {popup.sources.every((source) =>
              items.some((item) => excerptKey(item) === excerptKey({ source })),
            ) ? (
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
                  for (const source of popup.sources) add({ source })
                  clearSelection()
                }}
              >
                {popup.sources.length > 1 ? '按页摘录' : '摘录'}
              </button>
            )}
            {popup.sources.length === 1 && (
              <button
                onClick={() => {
                  translate(popup.source)
                  clearSelection()
                }}
              >
                翻译
              </button>
            )}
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
          map={spread.maps.get(reading.ocr.page)}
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
