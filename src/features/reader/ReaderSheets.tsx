import { useLayoutEffect } from 'react'
import { RotateCw } from 'lucide-react'
import type { Source } from '../../shared/model'
import type { ReaderProps, Rect } from './shared'
import type { AnnotationTools } from './useAnnotations'
import type { useSpread } from './useSpread'
import { useSheet } from './usePdfPage'
import { InPlaceLayer } from './InPlaceLayer'
import { AnnotationLayer } from './AnnotationLayer'
import { DrawingSurface } from './DrawingSurface'

type Props = Pick<ReaderProps, 'paperId' | 'excerpts' | 'lineTranslations' | 'changeTranslations'> & {
  browseTranslation?: (first: string) => void
  spread: ReturnType<typeof useSpread>
  tools?: AnnotationTools
  marks: Map<number, Rect[] | undefined>
  notice?: string
  onFrame?: (source: Source) => void
}

function Sheet({
  paperId,
  excerpts,
  spread,
  tools,
  marks,
  onFrame,
  n,
  lineTranslations,
  changeTranslations,
  browseTranslation,
}: Props & { n: number }) {
  const { book, pdf, page, zoom, layout, measure, register, activate } = spread
  const { sheet, current, issue, retry } = useSheet({
    pdf,
    zoom,
    page: n,
    width: layout.width,
    paired: layout.paired,
    measure,
  })
  useLayoutEffect(() => {
    if (current || issue) return register(n, current)
  }, [n, current, issue, register])
  const rects = marks.get(n)
  const scale =
    current && Math.abs(book.sheetWidth - current.width) > 0.01 ? book.sheetWidth / current.width : 1
  return (
    <div
      className="rd-sheet"
      style={{ width: book.sheetWidth, height: book.heightOf(n) }}
      data-page={n}
      aria-current={page === n ? 'page' : undefined}
      onPointerDownCapture={() => activate(n)}
    >
      {layout.paired && (
        <button
          type="button"
          className="rd-page-label"
          onClick={() => activate(n)}
          aria-label={'转到第 ' + n + ' 页'}
        >
          {n}
        </button>
      )}
      <div className="rd-surface">
        <div className="rd-content" style={{ transform: scale === 1 ? undefined : 'scale(' + scale + ')' }}>
          <div ref={sheet} className="rd-page" hidden={!current} />
          {current && lineTranslations?.length && changeTranslations && browseTranslation ? (
            <InPlaceLayer
              page={current}
              entries={lineTranslations}
              change={changeTranslations}
              browse={browseTranslation}
            />
          ) : null}
          {current && tools && (
            <AnnotationLayer
              map={current.map}
              paperId={paperId}
              page={n}
              annotations={tools.annotations}
              excerpts={excerpts}
              open={tools.open}
              draw={tools.mode === 'draw' || tools.caption?.page === n ? tools.shape : undefined}
              color={tools.color}
            />
          )}
          {current && onFrame && (
            <DrawingSurface
              draw="area"
              color="blue"
              onFrame={(rect) => onFrame({ paperId, page: n, quote: '', rect })}
            />
          )}
          {current && rects && (
            <div className="rd-marks" aria-hidden>
              {rects.map((rect, i) => (
                <span key={i} style={rect} />
              ))}
            </div>
          )}
        </div>
        {!current && (
          <div className="rd-status" role={issue ? 'alert' : 'status'}>
            {issue || '正在显示第 ' + n + ' 页…'}
            {issue && (
              <button className="btn" onClick={retry}>
                <RotateCw size={15} />
                重试
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function ReaderSheets(props: Props) {
  const { spread, notice } = props
  const { pane, layout, book, content, page, rows, current } = spread
  return (
    <div className="rd-viewport">
      <div
        ref={pane}
        className="rd-pane"
        tabIndex={0}
        aria-label={'第 ' + page + ' 页'}
        aria-busy={current === undefined}
      >
        <div
          ref={content}
          className="rd-book"
          data-spread={layout.paired}
          style={{ width: book.width, height: book.height }}
        >
          {rows.map((row) => (
            <div key={row.first} className="rd-row" style={{ top: row.top }}>
              {row.pages.map((n) => (
                <Sheet key={n} {...props} n={n} />
              ))}
            </div>
          ))}
        </div>
      </div>
      {notice && (
        <div className="rd-hint" role="status">
          {notice}
        </div>
      )}
    </div>
  )
}
