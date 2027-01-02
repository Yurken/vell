import { useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Source } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { AreaPreview } from '../reader/AreaPreview'
import { OcrPanel } from '../reader/OcrPanel'
import type { TextMap } from '../reader/shared'
import type { Excerpt } from './excerpts'

type Props = {
  source: Source
  pdf: PDFDocumentProxy
  map?: TextMap
  add: (item: Excerpt) => void
  close: () => void
}

export function TemporaryOcr({ source, pdf, map, add, close }: Props) {
  const [text, set] = useState<string>()
  return (
    <TaskPanel title="框选识字" draft={{ text }} onClose={close}>
      {map && source.rect && <AreaPreview map={map} area={source.rect} />}
      <OcrPanel
        image={{ pdf, source }}
        action="加入临时摘录"
        onResult={set}
        close={close}
        append={(ocr) => {
          add({ source, ocr })
          close()
        }}
      />
    </TaskPanel>
  )
}
