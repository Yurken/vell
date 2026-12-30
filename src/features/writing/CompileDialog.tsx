import { useEffect, useRef } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { Dialog } from '../../shared/ui'
import type { Project, Draft } from '../../shared/model'
import { type Proof, useCompile } from './useCompile'
import { ProofPreview } from './ProofPreview'

type Props = { project: Project; draft: Draft; initial?: Proof; onClose: () => void }
export function CompileDialog({ project, draft, initial, onClose }: Props) {
  const c = useCompile(project, draft, initial)
  // Consume the opening click once, including when StrictMode re-runs effects.
  const initialCompile = useRef(c.desktop && !initial ? c.compile : undefined)
  useEffect(() => {
    const start = initialCompile.current
    initialCompile.current = undefined
    void start?.()
  }, [])
  return (
    <Dialog title="LaTeX 编译预览" onClose={onClose}>
      <div className="row">
        <strong className="fill cut">{draft.title}</strong>
        <span className="muted">XeLaTeX</span>
      </div>
      {!c.desktop && <div>本地编译需要桌面版 Vell 和 TeX Live。浏览器中可以导出 TeX 源稿。</div>}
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
        {c.desktop && (c.proof || c.error) && (
          <ToolbarIcon label={c.proof ? '重新编译' : '重试编译'} disabled={!!c.busy} onClick={c.compile}>
            <RefreshCw />
          </ToolbarIcon>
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
