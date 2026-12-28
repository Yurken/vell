import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { Dialog, IconButton } from '../../shared/ui'
import type { Project, Draft } from '../../shared/model'
import { usePdfDocument } from '../reader/usePdfDocument'
import { useCompile, useProofCanvas } from './useCompile'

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

type Props = { project: Project; draft: Draft; onClose: () => void }
export function CompileDialog({ project, draft, onClose }: Props) {
  const c = useCompile(project, draft)
  return (
    <Dialog title="排版预览" onClose={onClose}>
      <div className="row">
        <strong className="fill cut">{draft.title}</strong>
        <span className="muted">XeLaTeX</span>
      </div>
      {!c.desktop && <div>在桌面版中安装 TeX Live 后即可本地排版。浏览器可导出 TeX 源稿。</div>}
      {c.proof && (
        <>
          <ProofPreview bytes={c.proof.bytes} />
          {c.proof.warnings.map((item) => (
            <div key={item}>{item}</div>
          ))}
        </>
      )}
      {c.error && <div role="alert">{c.error}</div>}
      {(c.saved || c.busy) && (
        <div className="muted" role="status">
          {c.busy || 'PDF 已保存。'}
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={c.exportTex} disabled={!!c.busy}>
          导出 TeX 源稿
        </button>
        {c.desktop && (
          <button className={'btn' + (c.proof ? '' : ' primary')} disabled={!!c.busy} onClick={c.compile}>
            {c.proof ? '重新排版' : '生成 PDF'}
          </button>
        )}
        {c.proof && (
          <button className="btn primary" disabled={!!c.busy} onClick={c.save}>
            <Download />
            另存 PDF
          </button>
        )}
      </div>
    </Dialog>
  )
}
