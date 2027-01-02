import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { TaskPanel } from '../../shared/ui'

function Thumbnail({
  pdf,
  page,
  active,
  select,
}: {
  pdf: PDFDocumentProxy
  page: number
  active: boolean
  select: (page: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stopped = false
    let task: RenderTask | undefined
    async function load() {
      const item = await pdf.getPage(page)
      const canvas = ref.current
      if (!canvas || stopped) return
      const base = item.getViewport({ scale: 1 })
      const viewport = item.getViewport({ scale: Math.min(200 / base.width, 240 / base.height) })
      canvas.width = Math.max(1, Math.ceil(viewport.width))
      canvas.height = Math.max(1, Math.ceil(viewport.height))
      task = item.render({ canvas, viewport, background: '#fff' })
      await task.promise
    }
    void load().catch(() => {
      if (!stopped) setFailed(true)
    })
    return () => {
      stopped = true
      task?.cancel()
    }
  }, [pdf, page])
  return (
    <button
      className="rd-thumb"
      onClick={() => select(page)}
      aria-current={active ? 'page' : undefined}
      aria-label={'第 ' + page + ' 页'}
    >
      {failed ? <span>无预览</span> : <canvas ref={ref} aria-hidden />}
      <span>{page}</span>
    </button>
  )
}

export function PageThumbnails({
  pdf,
  page,
  onPage,
  close,
}: {
  pdf: PDFDocumentProxy
  page: number
  onPage: (page: number) => void
  close: () => void
}) {
  const size = 12
  const [start, setStart] = useState(Math.floor((page - 1) / size) * size)
  const end = Math.min(pdf.numPages, start + size)
  return (
    <TaskPanel placement="wide" title="页面缩略图" onClose={close}>
      <div className="rd-thumbs">
        {Array.from({ length: end - start }, (_, i) => start + i + 1).map((n) => (
          <Thumbnail
            key={n}
            pdf={pdf}
            page={n}
            active={page === n}
            select={(target) => {
              if (target !== page) onPage(target)
              close()
            }}
          />
        ))}
      </div>
      {pdf.numPages > size && (
        <div className="row">
          <button className="btn" disabled={!start} onClick={() => setStart(start - size)}>
            上一组
          </button>
          <span className="muted fill">
            {start + 1} – {end} / {pdf.numPages}
          </span>
          <button className="btn" disabled={end === pdf.numPages} onClick={() => setStart(end)}>
            下一组
          </button>
        </div>
      )}
    </TaskPanel>
  )
}
