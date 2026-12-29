import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Source } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { useReaderMark } from './useReaderSelection'
import { usePageWidth, useSheet } from './usePdfPage'
import './reader.css'

type Props = {
  pdf: PDFDocumentProxy
  paperId: string
  label: string
  focus?: Source
  onPreview: (source?: Source) => void
}
export function VersionPage({ pdf, paperId, label, focus, onPreview }: Props) {
  const [page, jump] = useState(1)
  const n = focus?.page ?? page
  const { ref, width } = usePageWidth()
  const { sheet, current, issue } = useSheet({ pdf, page: n, zoom: 100, width, paired: false })
  const mark = useReaderMark(ref, current?.map, { paperId, page: n, focus })
  const shown = !!mark?.rects.length && !mark.error && !issue
  useEffect(() => {
    onPreview(shown ? focus : undefined)
    return () => onPreview(undefined)
  }, [shown, focus, onPreview])
  return (
    <section className="vr-page" aria-label={label + '原文'}>
      <div className="row">
        <strong>{label}</strong>
        <span className="fill" />
        {!focus && (
          <IconButton label={label + '上一页'} disabled={n <= 1} onClick={() => jump(n - 1)}>
            <ChevronLeft />
          </IconButton>
        )}
        {focus ? (
          <span>第 {n} 页</span>
        ) : (
          <input
            className="field inline-value"
            type="number"
            aria-label={label + '页码'}
            min={1}
            max={pdf.numPages}
            key={n}
            defaultValue={n}
            onBlur={(e) => {
              const next = Number(e.currentTarget.value)
              if (Number.isSafeInteger(next) && next >= 1 && next <= pdf.numPages) jump(next)
              else e.currentTarget.value = String(n)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        )}
        <span className="muted">/ {pdf.numPages}</span>
        {!focus && (
          <IconButton label={label + '下一页'} disabled={n >= pdf.numPages} onClick={() => jump(n + 1)}>
            <ChevronRight />
          </IconButton>
        )}
      </div>
      <div ref={ref} className="vr-canvas" tabIndex={0}>
        {issue ? (
          <p className="muted" role="alert">
            {issue}
          </p>
        ) : (
          !current && <p className="muted">读取中…</p>
        )}
        <div className="rd-sheet" hidden={!current || !!issue}>
          <div ref={sheet} className="rd-page" />
          {mark?.rects.length ? (
            <div className="rd-marks" aria-hidden>
              {mark.rects.map((rect, i) => (
                <span key={i} style={rect} />
              ))}
            </div>
          ) : null}
        </div>
      </div>
      {mark?.error && <span className="muted">{mark.error}</span>}
    </section>
  )
}
