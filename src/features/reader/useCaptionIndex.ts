import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Source } from '../../shared/model'
import { getText } from './usePdfFind'
import { captionsOnPage } from './captions'

type Scan = { found: Source[]; through: number; failed: number }

export function useCaptionIndex(pdf: PDFDocumentProxy, paperId: string) {
  const [scan, update] = useState<Scan>({ found: [], through: 0, failed: 0 })
  useEffect(() => {
    let stopped = false
    async function scanPages() {
      const found: Source[] = []
      let failed = 0
      for (let page = 1; page <= pdf.numPages; page++) {
        try {
          const text = await getText(pdf, page)
          if (stopped) return
          for (const item of captionsOnPage(paperId, page, text)) found.push(item)
        } catch {
          if (stopped) return
          failed++
        }
        if (page === pdf.numPages || page % 8 === 0 || page === 1) {
          update({ found: [...found], through: page, failed })
          await new Promise<void>((r) => setTimeout(r, 0))
          if (stopped) return
        }
      }
    }
    void scanPages()
    return () => {
      stopped = true
    }
  }, [pdf, paperId])
  return scan
}
