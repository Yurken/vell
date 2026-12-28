import { RotateCw } from 'lucide-react'
import type { ReaderProps, Rect } from './shared'
import type { AnnotationTools } from './useAnnotations'
import type { useSpread } from './useSpread'
import { AnnotationLayer } from './AnnotationLayer'

type Props = Pick<ReaderProps, 'paperId' | 'page' | 'excerpts'> & {
  spread: ReturnType<typeof useSpread>
  tools: AnnotationTools
  marks?: Rect[]
  otherMarks?: Rect[]
  activate: (n: number) => void
  notice?: string
}

export function ReaderSheets({
  paperId,
  page,
  excerpts,
  spread,
  tools,
  marks,
  otherMarks,
  activate,
  notice,
}: Props) {
  const { pane, layout, left, right, settled } = spread
  const sheets = layout.second ? [left, right] : [left]
  return (
    <div className="rd-viewport">
      <div ref={pane} className="rd-pane" tabIndex={0} aria-label={'第 ' + page + ' 页'} aria-busy={!settled}>
        <div className="rd-book" data-spread={layout.paired}>
          {sheets.map(({ page: n, current, sheet, issue, retry }, slot) => (
            <div
              key={slot}
              className="rd-sheet"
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
              <div ref={sheet} className="rd-page" hidden={!current} />
              {current ? (
                <AnnotationLayer
                  key={n}
                  map={current.map}
                  paperId={paperId}
                  page={n}
                  annotations={tools.annotations}
                  excerpts={excerpts}
                  open={tools.open}
                  draw={tools.mode === 'draw' || tools.caption?.page === n ? tools.shape : undefined}
                  color={tools.color}
                />
              ) : (
                <div className="rd-status" style={{ width: layout.width }} role={issue ? 'alert' : 'status'}>
                  {issue || '正在显示第 ' + n + ' 页…'}
                  {issue && (
                    <button className="btn" onClick={retry}>
                      <RotateCw size={15} />
                      重试
                    </button>
                  )}
                </div>
              )}
              {(page === n ? marks : otherMarks) && (
                <div className="rd-marks" aria-hidden>
                  {(page === n ? marks : otherMarks)?.map((rect, i) => <span key={i} style={rect} />)}
                </div>
              )}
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
