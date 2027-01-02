import { TaskPanel } from '../../shared/Dialog'
import { size } from '../backup/backupSummary'
import type { OriginalRequest } from './originals'
import { useOriginalRecovery } from './useOriginalRecovery'

type Props = { projectId: string; rows: OriginalRequest[]; close: () => void; onRecovered?: () => void }

export default function OriginalDialog({ projectId, rows, close, onRecovered }: Props) {
  const { busy, error, local, names, picker, attachLocal, select, cancel } = useOriginalRecovery(
    projectId,
    rows,
    close,
    onRecovered,
  )
  const ready = local?.size === rows.length
  const single = rows.length === 1
  return (
    <TaskPanel title="补入原件" onClose={cancel}>
      <div className="scroller results">
        {rows.map(({ reference, title, source, order }) => {
          const match = local?.get(source.paperId)
          const label = reference?.title || title || '原文'
          return (
            <div className="list-row" key={source.paperId}>
              <div className="fill cut">
                <span title={label}>
                  {order && '[' + order + '] '}
                  {label}
                </span>
                <br />
                <span className="muted">
                  {match ? '本机 · ' + names.get(match.projectId) : '第 ' + source.page + ' 页 · 缺少原件'}
                </span>
              </div>
              {match && <span className="muted">{size(match.size)}</span>}
            </div>
          )
        })}
      </div>
      <p className="hint">
        {ready
          ? '只关联 PDF，保留文稿书目。'
          : single
            ? '请选择引用时使用的 PDF。文件名可以不同。'
            : '部分原件已变化，请返回书目重新选择。'}
      </p>
      {error && (
        <span role="alert" className="red">
          {error}
        </span>
      )}
      <div className="actions">
        {busy && (
          <span className="muted fill" role="status">
            正在核对文件…
          </span>
        )}
        <button className="btn" onClick={cancel}>
          取消
        </button>
        {single && (
          <>
            <input
              type="file"
              hidden
              ref={picker}
              aria-label="选择引用原件"
              accept=".pdf,application/pdf"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void select(f)
              }}
            />
            <button className={ready ? 'btn' : 'btn primary'} disabled={busy} onClick={() => void select()}>
              选择 PDF
            </button>
          </>
        )}
        {ready && (
          <button className="btn primary" disabled={busy} onClick={() => void attachLocal()}>
            {single ? '从本机补入' : '补入 ' + rows.length + ' 份原件'}
          </button>
        )}
      </div>
    </TaskPanel>
  )
}
