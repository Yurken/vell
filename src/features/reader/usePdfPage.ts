import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { useLatest } from '../../shared/useLatest'
import { indexPage } from './shared'
import { pdfLines } from './pdfLines'
import { selectionAfterRepaint } from './selection'
import type { GlyphRun, TextMap } from './shared'

export type RenderedPage = {
  width: number
  height: number
  page: number
  paired: boolean
  map: TextMap
  problem?: string
}

export function usePageWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const host = ref.current
    if (!host) return
    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect
      if (width > 0) setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  return { ref, ...size }
}

interface PageProps {
  pdf: PDFDocumentProxy
  page: number
  zoom: number
  width: number
  paired: boolean
  measure?: (page: number, ratio: number) => void
}

export function pageWidth(width: number, zoom: number) {
  return (Math.min(width, 850) * zoom) / 100
}

export function useSheet({ pdf, page, zoom, width, paired, measure }: PageProps) {
  const sheet = useRef<HTMLDivElement>(null)
  const [rendered, setRendered] = useState<(RenderedPage & { pdf: PDFDocumentProxy; dpr: number }) | null>(null)
  const previous = useLatest(rendered)
  const [issue, setIssue] = useState<{ page: number; message: string } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const host = sheet.current
    if (!host || !width || !page) return
    const last = previous.current
    const dpr = window.devicePixelRatio || 1
    // A task can close before the deferred paint begins. If we're back at the
    // original size, keep the live text layer and any selection made on it.
    if (
      last?.pdf === pdf &&
      last.page === page &&
      last.paired === paired &&
      last.dpr === dpr &&
      last.map.layer.parentElement === host &&
      Math.abs(last.width - pageWidth(width, zoom)) < 0.01
    ) {
      setIssue(null)
      return
    }
    let stopped = false
    let painting: RenderTask | undefined
    let textLayer: TextLayer | undefined

    async function paint(target: HTMLDivElement) {
      const pdfPage = await pdf.getPage(page)
      if (stopped) return
      const natural = pdfPage.getViewport({ scale: 1 })
      measure?.(page, natural.height / natural.width)
      const viewport = pdfPage.getViewport({ scale: pageWidth(width, zoom) / natural.width })
      const w = viewport.width
      const h = viewport.height
      const resolution = Math.min(
        dpr,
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
      const lines = pdfLines(content?.items ?? [], indexed, viewport)
      const map = { text: indexed.text, runs, layer, lines }
      const last = previous.current
      const restore = last?.page === page ? selectionAfterRepaint(last.map, map) : undefined
      target.style.width = w + 'px'
      target.style.height = h + 'px'
      target.replaceChildren(canvas, layer)
      restore?.()
      setRendered({ pdf, dpr, page, map, problem, paired, width: w, height: h })
      setIssue(null)
    }

    // The continuous reader scales the previous canvas and its overlays as a
    // unit during a gesture. Wait for it to settle before repainting at full DPI.
    const start = () =>
      void paint(host).catch(() => {
        if (!stopped) setIssue({ page, message: '无法显示第 ' + page + ' 页。' })
      })
    const timer = measure && host.firstChild ? window.setTimeout(start, 100) : undefined
    if (!timer) start()
    return () => {
      clearTimeout(timer)
      stopped = true
      painting?.cancel()
      textLayer?.cancel()
    }
  }, [pdf, page, zoom, width, attempt, paired, measure, previous])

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
