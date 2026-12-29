import { Download } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import type { Project, Draft } from '../../shared/model'
import { useCompile } from './useCompile'
import { ProofPreview } from './ProofPreview'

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
