import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLatest } from '../../shared/useLatest'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { clamp, indexPage } from './shared'
import type { GlyphRun, TextMap } from './shared'

type RenderedPage = {
  page: number
  paired: boolean
  map: TextMap
  problem?: string
}

export function usePageWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const host = ref.current
    if (!host) return
    const observer = new ResizeObserver((entries) => {
      const size = Math.floor(entries[0].contentRect.width)
      if (size > 0) setWidth(size)
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

interface PageProps {
  pdf: PDFDocumentProxy
  page: number
  zoom: number
  width: number
  paired: boolean
}

export function usePdfPage({
  pdf,
  page,
  zoom,
  onText,
}: Pick<PageProps, 'pdf' | 'page' | 'zoom'> & { onText: (text: string) => void }) {
  const { ref: pane, width } = usePageWidth()
  const state = useSheet({ pdf, page, zoom, width, paired: false })
  const { current } = state
  const provide = useLatest(onText)
  useEffect(() => {
    provide.current(current?.map.text ?? '')
  }, [provide, current, page])
  return { pane, ...state }
}

export function useSheet({ pdf, page, zoom, width, paired }: PageProps) {
  const sheet = useRef<HTMLDivElement>(null)
  const [rendered, setRendered] = useState<RenderedPage | null>(null)
  const [issue, setIssue] = useState<{ page: number; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const host = sheet.current
    if (!page) {
      setRendered(null)
      return
    }
    if (!host || !width) return
    let stopped = false
    let painting: RenderTask | undefined
    let textLayer: TextLayer | undefined

    async function paint(target: HTMLDivElement) {
      const pdfPage = await pdf.getPage(page)
      if (stopped) return
      const naturalWidth = pdfPage.getViewport({ scale: 1 }).width
      const logicalWidth = (Math.min(width, 850) * zoom) / 100
      const viewport = pdfPage.getViewport({ scale: logicalWidth / naturalWidth })
      const w = viewport.width
      const h = viewport.height
      const resolution = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt((paired ? 7_000_000 : 14_000_000) / (w * h)),
        8192 / Math.max(w, h),
      )
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.ceil(w * resolution))
      canvas.height = Math.max(1, Math.ceil(h * resolution))
      canvas.setAttribute('aria-hidden', 'true')
      const layer = document.createElement('div')
      layer.className = 'rd-text textLayer'
      layer.style.setProperty('--total-scale-factor', String(viewport.scale * viewport.userUnit))

      painting = pdfPage.render({
        canvas,
        viewport,
        transform: [canvas.width / w, 0, 0, canvas.height / h, 0, 0],
        background: '#fff',
      })
      const [content] = await Promise.all([pdfPage.getTextContent().catch(() => null), painting.promise])
      if (stopped) return
      const indexed = indexPage(content?.items ?? [])
      const runs: GlyphRun[] = []
      let problem: string | undefined
      if (content && indexed.text.trim()) {
        try {
          textLayer = new TextLayer({ textContentSource: content, container: layer, viewport })
          await textLayer.render()
          if (stopped) return
          for (const { index, start, end } of indexed.runs) {
            const node = textLayer.textDivs[index]?.firstChild
            if (node instanceof Text) runs.push({ node, start, end })
          }
        } catch {
          if (stopped) return
          problem = '本页文字无法定位，仍可查看页面。'
        }
      } else {
        problem = '本页没有可选文字。'
      }

      // Commit the canvas and selectable text together, so a resize never shows
      // a text layer from a different page or zoom level.
      target.style.width = w + 'px'
      target.style.height = h + 'px'
      target.replaceChildren(canvas, layer)
      const map = { text: indexed.text, runs, layer }
      setRendered({ page, map, problem, paired })
      setIssue(null)
    }

    void paint(host).catch(() => {
      if (!stopped) setIssue({ page, message: '无法显示第 ' + page + ' 页。' })
    })
    return () => {
      stopped = true
      painting?.cancel()
      textLayer?.cancel()
    }
  }, [pdf, page, zoom, width, attempt, paired])

  return {
    page,
    sheet,
    current: rendered?.page === page && rendered.paired === paired ? rendered : null,
    issue: issue?.page === page ? issue.message : null,
    retry: () => {
      setIssue(null)
      setAttempt((n) => n + 1)
    },
  }
}

// Keep the same reading progress when the sidebars change the paper width.
// Coalesce scroll events to one update per frame.
export function useReadingProgress(
  pane: React.RefObject<HTMLDivElement | null>,
  current: RenderedPage | null,
  scroll = 0,
  onScrollChange?: (progress: number) => void,
) {
  const initial = useLatest(scroll)
  const publish = useLatest(onScrollChange)
  const position = useRef({ page: 0, percent: 0, paired: false })
  useLayoutEffect(() => {
    const scroller = pane.current
    if (!scroller || !current) return
    const { page, paired } = current
    const top =
      position.current.page === page && position.current.paired === paired
        ? position.current.percent
        : paired
          ? 0
          : initial.current
    position.current = { page, paired, percent: clamp(top, 0, 1) }
    scroller.scrollTop = position.current.percent * (scroller.scrollHeight - scroller.clientHeight)
    let frame = 0
    const update = () => {
      frame = 0
      const extent = scroller.scrollHeight - scroller.clientHeight
      if (extent <= 0) return
      const fraction = clamp(scroller.scrollTop / extent, 0, 1)
      if (Math.abs(position.current.percent - fraction) < 0.001) return
      position.current.percent = fraction
      if (!paired) publish.current?.(fraction)
    }
    const schedule = () => {
      frame ||= requestAnimationFrame(update)
    }
    scroller.addEventListener('scroll', schedule, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener('scroll', schedule)
    }
  }, [pane, current, initial, publish])
}
