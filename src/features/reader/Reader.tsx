import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Lock, RotateCw } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { useAnnotations } from './useAnnotations'
import { ReaderSheets } from './ReaderSheets'
import { StoredStudies, useStudySession } from './StudySession'
import { useSelectionActions } from './SelectionActions'
import { AnnotationDialogs } from './AnnotationDialogs'
import { ReadingRemarks } from './ReadingRemarks'
import { CaptionIndex } from './CaptionIndex'
import { PageThumbnails } from './PageThumbnails'
import { usePdfOutline } from './usePdfOutline'
import { ReaderToolbar } from './ReaderToolbar'
import { usePdfDocument } from './usePdfDocument'
import { useSpread } from './useSpread'
import { usePdfFind } from './usePdfFind'
import { useReaderKeyboard } from './useReaderKeyboard'
import { useReaderMark, useTextSelection } from './useReaderSelection'
import { clamp, sourceAt } from './shared'
import type { ReaderProps } from './shared'
import './reader.css'
import './markup.css'
import './captions.css'

export type { ReaderProps } from './shared'

function PendingReturn({
  onBack,
  backLabel,
  immediate,
}: {
  onBack: () => void
  backLabel: string
  immediate: boolean
}) {
  const [slow, show] = useState(false)
  useEffect(() => {
    if (immediate) return
    const timeout = window.setTimeout(() => show(true), 900)
    return () => clearTimeout(timeout)
  }, [immediate])
  if (!immediate && !slow) return null
  return (
    <button className="btn" onClick={onBack}>
      {backLabel}
    </button>
  )
}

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
      {(message || unlock) && <StoredStudies key={props.paperId} {...props} />}
      {props.onBack && (
        <PendingReturn
          onBack={props.onBack}
          backLabel={props.backLabel ?? '返回文稿'}
          immediate={!!message || !!unlock}
        />
      )}
    </div>
  )
}

function DocumentView(props: ReaderProps & { pdf: PDFDocumentProxy }) {
  const { pdf, paperId, onPage, onZoom, onClip, onInsert } = props
  const page = clamp(props.page, 1, pdf.numPages)
  const zoom = clamp(props.zoom, 50, 300)
  useEffect(() => {
    if (props.page !== page) onPage(page)
  }, [page, props.page, onPage])
  const spread = useSpread(pdf, { ...props, page, zoom })
  const { pane, layout, left, right, active, settled } = spread
  const { current } = active
  const activate = (n: number) => {
    if (n !== page) onPage(n)
  }
  const study = useStudySession(props, pdf, page)
  const find = usePdfFind(pdf, page, onPage)
  const outline = usePdfOutline(pdf, onPage)
  const tools = useAnnotations(props, find.close)
  const selection = useTextSelection(
    paperId,
    left.issue ? layout.second : layout.first,
    activate,
    left.issue ? right.current?.map : left.current?.map,
    left.issue ? undefined : right.current?.map,
  )
  const mark = useReaderMark(
    pane,
    settled ? current?.map : undefined,
    { paperId, page, focus: props.focus ?? tools.jump },
    find.match,
    true,
    tools.jump,
  )
  const other = page === layout.first ? right : left
  const otherMark = useReaderMark(
    pane,
    settled ? other.current?.map : undefined,
    { paperId, page: other.page },
    find.match?.page === page ? find.partner : undefined,
    false,
  )
  useReaderKeyboard({
    page,
    onPage,
    zoom,
    onZoom,
    find,
    count: pdf.numPages,
    previous: layout.previous,
    next: layout.next,
    pane,
    clearSelection: selection.clearSelection,
  })
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(false), 2100)
    return () => clearTimeout(timer)
  }, [hint])

  const { actions, quote, clip } = useSelectionActions({
    selection,
    reader: props,
    tools,
    fallback: mark?.span && current && sourceAt(paperId, page, current.map.text, mark.span),
    onMissing: () => setHint(true),
  })

  const notice = mark?.error ?? current?.problem ?? (hint && !selection.popup ? '请先选中原文。' : '')
  return (
    <section className="rd-root" aria-label="PDF 阅读器">
      <ReaderToolbar
        page={page}
        zoom={zoom}
        onPage={onPage}
        onZoom={onZoom}
        find={find}
        outline={outline.entries.length ? outline.show : undefined}
        clip={clip}
        quote={quote}
        layout={layout}
        spread={props.spread}
        onSpread={props.onSpread}
        study={study.open}
        onReferences={props.onReferences}
        count={pdf.numPages}
        onBack={props.split ? undefined : props.onBack}
        backLabel={props.backLabel}
        tools={tools}
        canAnnotate={!!props.onAnnotations}
      />
      <div ref={tools.stage} className="rd-stage">
        <ReaderSheets
          paperId={paperId}
          page={page}
          excerpts={props.excerpts}
          spread={spread}
          tools={tools}
          marks={mark?.rects}
          otherMarks={otherMark?.rects}
          activate={activate}
          notice={notice}
        />
        <ReadingRemarks
          page={page}
          paperId={paperId}
          tools={tools}
          focus={props.focus}
          onClip={onClip}
          onInsert={onInsert}
        />
      </div>
      {study.dialog}
      {tools.mode === 'thumbs' && (
        <PageThumbnails pdf={pdf} page={page} onPage={onPage} close={tools.close} />
      )}
      {tools.mode === 'figures' && <CaptionIndex pdf={pdf} paperId={paperId} tools={tools} />}
      <AnnotationDialogs
        matrixAction={props.matrixAction}
        pdf={pdf}
        prepare={props.prepare}
        tools={tools}
        map={current?.map}
        onClip={onClip}
        onInsert={onInsert}
      />
      {outline.open && (
        <Dialog title="文献目录" onClose={outline.close}>
          {props.onAnnotations && (
            <button
              className="btn"
              onClick={() => {
                outline.close()
                tools.setMode('figures')
              }}
            >
              图表目录
            </button>
          )}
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
      {actions}
    </section>
  )
}
