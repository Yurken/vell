import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { usePdfDocument } from '../reader/usePdfDocument'
import { useProofCanvas } from './useCompile'

export function ProofPreview({ bytes, onReady }: { bytes: Uint8Array; onReady?: (ready: boolean) => void }) {
  const { pdf, message, unlock } = usePdfDocument(bytes)
  const [page, setPage] = useState(1)
  const { ref, failed } = useProofCanvas(pdf, page)
  useEffect(() => {
    onReady?.(!!pdf && !failed)
  }, [pdf, failed, onReady])
  if (unlock) return <div role="alert">请先为送审稿提供未加密的 PDF。</div>
  if (message || failed) return <div role="alert">{message || '无法显示当前页，可以另存 PDF 后查看。'}</div>
  if (!pdf)
    return (
      <div className="muted" role="status">
        正在打开 PDF…
      </div>
    )
  return (
    <>
      <div style={{ overflow: 'auto', maxHeight: '48vh', border: '1px solid var(--line)', flex: 'none' }}>
        <canvas
          key={page}
          ref={ref}
          style={{ display: 'block', width: '100%' }}
          aria-label={'排版稿第 ' + page + ' 页'}
        />
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <IconButton label="上一页" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          <ChevronLeft />
        </IconButton>
        <span>
          {page} / {pdf.numPages}
        </span>
        <IconButton label="下一页" disabled={page >= pdf.numPages} onClick={() => setPage(page + 1)}>
          <ChevronRight />
        </IconButton>
      </div>
    </>
  )
}
