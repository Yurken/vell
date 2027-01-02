// @refresh reset
// Hooks in imported .ts modules can change order without a new Fast Refresh
// signature. Recreate the reader on hot updates using the saved page and zoom.
import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { Lock, RotateCw } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import { useAnnotations } from './useAnnotations'
import { ReaderSheets } from './ReaderSheets'
import { StoredStudies, useStudySession } from './StudySession'
import { useSelectionActions } from './SelectionActions'
import { useLineTranslations } from './LineTranslationDialog'
import { AnnotationDialogs } from './AnnotationDialogs'
import { ReadingRemarks } from './ReadingRemarks'
import { CaptionIndex } from './CaptionIndex'
import { PageThumbnails } from './PageThumbnails'
import { usePdfOutline } from './usePdfOutline'
import { ReaderControls, ReaderToolbar } from './ReaderToolbar'
import { usePdfDocument } from './usePdfDocument'
import { useSpread } from './useSpread'
import { usePdfFind } from './usePdfFind'
import { useReaderKeyboard } from './useReaderKeyboard'
import { useReaderHighlights } from './useReaderHighlights'
import { useTextSelection } from './useReaderSelection'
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
  const { pane, layout, current } = spread
  const study = useStudySession(props, pdf, page)
  const find = usePdfFind(pdf, page, onPage, props)
  const outline = usePdfOutline(pdf, onPage)
  const tools = useAnnotations(props, find.close, pane)
  const translations = useLineTranslations(props, spread.maps, tools.locate)
  const [showOriginal, peek] = useState(false)
  const selection = useTextSelection(paperId, spread.maps, spread.activate)
  const { mark, marks, focus } = useReaderHighlights(spread, props, find, tools.jump)
  useReaderKeyboard({
    page,
    onPage,
    zoom,
    onZoom,
    find,
    count: pdf.numPages,
    rowHeight: spread.book.rowFor(page).height + spread.book.gap,
    pane,
    clearSelection: selection.clearSelection,
    closeTool: tools.mode ? tools.close : undefined,
    undoAnnotation: tools.canUndo ? tools.undo : undefined,
  })
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!hint) return
    const timer = setTimeout(() => setHint(false), 2100)
    return () => clearTimeout(timer)
  }, [hint])

  const { actions, quote, clip, premiseRow } = useSelectionActions({
    translate: translations.translate,
    selection,
    reader: props,
    tools,
    fallback:
      !find.remark && mark?.span && current ? sourceAt(paperId, page, current.map.text, mark.span) : null,
    onMissing: () => setHint(true),
  })

  const notice = mark?.error ?? current?.problem ?? (hint && !selection.selected ? '请先选中原文。' : '')
  return (
    <section className="rd-root" aria-label="PDF 阅读器" data-find-remark={find.remark ? true : undefined}>
      <ReaderToolbar
        page={page}
        onPage={onPage}
        find={find}
        outline={outline.entries.length ? outline.show : undefined}
        clip={clip}
        quote={quote}
        study={study.open}
        translations={translations.browse ? () => translations.browse?.() : undefined}
        onReferences={props.onReferences}
        count={pdf.numPages}
        onBack={props.split ? undefined : props.onBack}
        backLabel={props.backLabel}
        tools={tools}
        canAnnotate={!!props.onAnnotations}
      />
      <div ref={tools.stage} className="rd-stage">
        <div className="rd-document" data-peek-original={showOriginal || undefined}>
          <ReaderSheets
            paperId={paperId}
            excerpts={props.excerpts}
            lineTranslations={props.lineTranslations}
            changeTranslations={props.changeTranslations}
            browseTranslation={translations.browse}
            spread={spread}
            tools={tools}
            marks={marks}
          />
          <ReaderControls
            page={page}
            count={pdf.numPages}
            onPage={onPage}
            zoom={zoom}
            onZoom={onZoom}
            layout={layout}
            spread={props.spread}
            onSpread={props.onSpread}
            peek={props.lineTranslations?.some((entry) => !entry.hidden) ? peek : undefined}
          />
        </div>
        <ReadingRemarks
          page={page}
          paperId={paperId}
          tools={tools}
          focus={focus}
          onClip={onClip}
          onInsert={onInsert}
          onUses={props.onUses}
        />
      </div>
      {notice && (
        <div className="rd-hint" role="status">
          {notice}
        </div>
      )}
      {premiseRow}
      {study.dialog}
      {translations.dialog}
      {tools.mode === 'thumbs' && (
        <PageThumbnails pdf={pdf} page={page} onPage={onPage} close={tools.close} />
      )}
      {tools.mode === 'figures' && <CaptionIndex pdf={pdf} paperId={paperId} tools={tools} />}
      <AnnotationDialogs
        diagram={study.diagram}
        onMore={props.onMore}
        matrixAction={props.matrixAction}
        pdf={pdf}
        prepare={props.prepare}
        tools={tools}
        map={spread.maps.get(tools.editing?.source.page ?? page)}
        onClip={onClip}
        onInsert={onInsert}
        onUses={props.onUses}
      />
      {outline.open && (
        <TaskPanel title="文献目录" onClose={outline.close}>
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
        </TaskPanel>
      )}
      {actions}
    </section>
  )
}
