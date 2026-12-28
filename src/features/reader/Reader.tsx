import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Lock, RotateCw } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { useAnnotations } from './useAnnotations'
import { AnnotationLayer } from './AnnotationLayer'
import { AnnotationDialogs } from './AnnotationDialogs'
import { PageThumbnails } from './PageThumbnails'
import { usePdfOutline } from './usePdfOutline'
import { ReaderToolbar } from './ReaderToolbar'
import { usePdfDocument } from './usePdfDocument'
import { usePdfPage, useReadingProgress } from './usePdfPage'
import { usePdfFind } from './usePdfFind'
import { useReaderKeyboard } from './useReaderKeyboard'
import { useReaderMark, useTextSelection } from './useReaderSelection'
import { clamp, sourceAt } from './shared'
import type { ReaderProps } from './shared'
import './reader.css'

export type { ReaderProps } from './shared'

export function Reader(props: ReaderProps) {
  const { pdf, unlock, message, retry } = usePdfDocument(props.data)
  if (pdf) return <DocumentView key={props.paperId} {...props} pdf={pdf} />
  return (
    <div className="rd-status" role="status">
      {unlock ? (
        <form
          className="rd-password"
          onSubmit={(event) => {
            event.preventDefault()
            const form = event.currentTarget
            const password = new FormData(form).get('password')
            form.reset()
            if (typeof password === 'string') unlock(password)
          }}
        >
          <Lock size={19} />
          {message && <p>{message}</p>}
          <input
            autoFocus
            name="password"
            type="password"
            required
            autoComplete="off"
            className="field"
            aria-label="PDF 密码"
            placeholder="PDF 密码"
          />
          <button className="btn primary" type="submit">
            打开文献
          </button>
        </form>
      ) : message ? (
        <>
          {message}
          <button type="button" className="btn" onClick={retry}>
            <RotateCw size={15} />
            重试
          </button>
        </>
      ) : (
        '正在打开文献…'
      )}
      {props.onBack && (
        <button className="btn" onClick={props.onBack}>
          {props.backLabel ?? '返回文稿'}
        </button>
      )}
    </div>
  )
}

function DocumentView(props: ReaderProps & { pdf: PDFDocumentProxy }) {
  const { pdf, paperId, onPage, onZoom, onClip, onInsert, onAsk } = props
  const page = clamp(props.page, 1, pdf.numPages)
  const zoom = clamp(props.zoom, 50, 300)
  useEffect(() => {
    if (props.page !== page) onPage(page)
  }, [page, props.page, onPage])
  const { pane, sheet, current, issue, retry } = usePdfPage({ pdf, page, zoom, onText: props.onText })
  const find = usePdfFind(pdf, page, onPage)
  const outline = usePdfOutline(pdf, onPage)
  const tools = useAnnotations(props)
  const { popup, clearSelection } = useTextSelection(paperId, page, current?.map)
  useReadingProgress(pane, current, props.scroll, props.onScrollChange)
  const mark = useReaderMark(
    pane,
    current?.map,
    { paperId, page, focus: props.focus ?? tools.jump },
    find.match,
  )
  useReaderKeyboard({ page, onPage, zoom, onZoom, find, count: pdf.numPages, pane, clearSelection })
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(false), 2100)
    return () => clearTimeout(timer)
  }, [hint])

  function applyText(action: ReaderProps['onClip']) {
    const source =
      popup?.source ?? (mark?.span && current && sourceAt(paperId, page, current.map.text, mark.span))
    if (!source) {
      setHint(true)
      return
    }
    clearSelection()
    action(source)
  }

  const notice = mark?.error ?? current?.problem ?? (hint && !popup ? '请先选中原文。' : '')
  return (
    <section className="rd-root" aria-label="PDF 阅读器">
      <ReaderToolbar
        page={page}
        zoom={zoom}
        onPage={onPage}
        onZoom={onZoom}
        find={find}
        outline={outline.entries.length ? outline.show : undefined}
        clip={() => applyText(onClip)}
        quote={() => applyText(onInsert)}
        count={pdf.numPages}
        onBack={props.onBack}
        backLabel={props.backLabel}
        tools={tools}
        canAnnotate={!!props.onAnnotations}
      />
      <div className="rd-viewport">
        <div
          ref={pane}
          className="rd-pane"
          tabIndex={0}
          aria-label={'第 ' + page + ' 页'}
          aria-busy={!current && !issue}
        >
          <div className="rd-sheet" style={{ visibility: current ? 'visible' : 'hidden' }}>
            <div ref={sheet} className="rd-page" />
            {current && (
              <AnnotationLayer
                key={page}
                map={current.map}
                paperId={paperId}
                page={page}
                annotations={tools.annotations}
                excerpts={props.excerpts}
                open={tools.open}
                draw={tools.mode === 'draw'}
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
              <RotateCw size={15} />
              重试
            </button>
          </div>
        ) : !current ? (
          <div className="rd-status" role="status">
            正在显示第 {page} 页…
          </div>
        ) : (
          notice && (
            <div className="rd-hint" role="status">
              {notice}
            </div>
          )
        )}
      </div>
      {tools.mode === 'thumbs' && (
        <PageThumbnails pdf={pdf} page={page} onPage={onPage} close={tools.close} />
      )}
      <AnnotationDialogs tools={tools} map={current?.map} onClip={onClip} onInsert={onInsert} />
      {outline.open && (
        <Dialog title="文献目录" onClose={outline.close}>
          {outline.error && (
            <div role="alert" className="muted">
              此目录项没有有效页码。
            </div>
          )}
          <div className="rd-outline">
            {outline.entries.map((entry, i) => (
              <button
                type="button"
                className="list-row"
                key={i}
                style={{ paddingLeft: Math.min(entry.depth, 6) * 14 + 7 }}
                onClick={() => void outline.choose(entry)}
              >
                {entry.title}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {popup &&
        createPortal(
          <div
            className="rd-popup"
            role="group"
            aria-label="选区操作"
            onMouseDown={(event) => event.preventDefault()}
            style={{ left: popup.x, top: popup.y }}
          >
            <button type="button" onClick={() => applyText(onClip)}>
              摘录
            </button>
            {props.onAnnotations && (
              <>
                <button type="button" onClick={() => applyText((s) => tools.open(s, true))}>
                  高亮
                </button>
                <button type="button" onClick={() => applyText((s) => tools.open(s))}>
                  备注
                </button>
              </>
            )}
            <button type="button" onClick={() => applyText(onAsk)}>
              询问 Vell
            </button>
            <button type="button" onClick={() => applyText(onInsert)}>
              用于文稿
            </button>
            {props.onMore && (
              <button type="button" aria-label="更多选区操作" onClick={() => applyText(props.onMore!)}>
                更多
              </button>
            )}
          </div>,
          document.body,
        )}
    </section>
  )
}
