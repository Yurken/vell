import type { Draft, Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { size } from '../backup/backupSummary'
import { useManuscriptCopy, type CopyPicker } from './useManuscriptCopy'
import '../backup/backup.css'
import './manuscriptCopy.css'

type Row = { id: string; name: string; result?: string; size?: number }
function Options({
  label,
  rows,
  picker,
  busy,
}: {
  label: string
  rows: Row[]
  picker: CopyPicker
  busy: boolean
}) {
  if (!rows.length) return null
  const count = picker.selected.size
  const all = count === rows.length
  return (
    <div role="group" aria-label={label}>
      <div className="row">
        <span className="muted fill">
          {label} · {count} / {rows.length}
        </span>
        {rows.length > 1 && (
          <button
            className="ghost"
            disabled={busy}
            onClick={() => picker.setAll(all ? [] : rows.map((r) => r.id))}
          >
            {all ? '取消全选' : '全选'}
          </button>
        )}
      </div>
      <div className="backup-items scroller">
        {rows.map((r) => (
          <label className="list-row" key={r.id}>
            <input
              type="checkbox"
              aria-label={r.name}
              disabled={busy}
              checked={picker.selected.has(r.id)}
              onChange={() => picker.toggle(r.id)}
            />
            <span className="fill">
              {r.name}
              {r.result && <span className="muted manuscript-result">{r.result}</span>}
            </span>
            {!!r.size && <span className="muted">{size(r.size)}</span>}
          </label>
        ))}
      </div>
    </div>
  )
}

type Props = { project: Project; draft: Draft; back: () => void; done: () => void }
export function ManuscriptCopyDialog({ project, draft, back, done }: Props) {
  const { scope, pdfs, runs, error, busy, submit } = useManuscriptCopy(project, draft, done)
  return (
    <TaskPanel
      title="可编辑文稿"
      onClose={() => {
        if (!busy) back()
      }}
    >
      <div className="stack manuscript-content">
        <strong>{draft.title || '未命名文稿'}</strong>
        <span className="muted">
          正文 · {scope.refs.length} 条书目 · {scope.figures} 幅插图
        </span>
      </div>
      <div className="stack scroller manuscript-options">
        <Options
          label="附上 PDF 原件"
          rows={scope.pdfs.map((r) => ({ ...r, name: r.title }))}
          picker={pdfs}
          busy={busy}
        />
        {!!scope.missingPdfs && (
          <p className="hint">
            <strong>{scope.missingPdfs} 份原件不在项目中。</strong>保留已有书目和页码。
          </p>
        )}
        <Options label="附上实验结果" rows={scope.runs} picker={runs} busy={busy} />
        {!!scope.missingRuns && <p className="hint">{scope.missingRuns} 条关联实验没有可用结果。</p>}
      </div>
      <p className="hint hint-parts">
        <strong>不含便签、历史版本、对话和日志。</strong>
        <span>在 Vell 中打开后，可新建项目或加入已有项目。</span>
      </p>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={back} disabled={busy}>
          返回
        </button>
        <button className="btn primary" disabled={busy} onClick={() => void submit()}>
          {busy ? '正在打包…' : '保存副本'}
        </button>
      </div>
    </TaskPanel>
  )
}
