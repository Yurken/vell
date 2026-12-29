import type { BackupSelection } from './useBackup'
import { size, summary } from './backupSummary'
import './backup.css'

type Props = { selection: BackupSelection; busy: boolean; restore?: boolean }
export function BackupProjects({ selection: s, busy, restore }: Props) {
  const { projects, selected, active, files, error } = s
  const all = projects.length === selected.size
  const title = restore ? '恢复项目' : '备份项目'
  const multiple = projects.length > 1
  const total = files.reduce((n, f) => n + f.size, 0)
  return (
    <div className="backup-projects" role="group" aria-label={title}>
      {multiple && (
        <div className="row">
          <span className="muted fill" aria-live="polite">
            已选 {selected.size} / {projects.length} 个项目
            {!restore && total > 0 && ' · 原件 ' + size(total)}
          </span>
          <button className="ghost" type="button" disabled={busy} onClick={() => s.setAll(!all)}>
            {all ? '取消全选' : '全选'}
          </button>
        </div>
      )}
      <div className="backup-items scroller">
        {projects.map((p) => (
          <label key={p.id} className="list-row">
            {multiple && (
              <input
                type="checkbox"
                aria-label={p.name}
                checked={selected.has(p.id)}
                disabled={busy}
                onChange={() => s.toggle(p.id)}
              />
            )}
            <span className="fill">
              <span className="row">
                <span className="cut fill" title={p.name}>
                  {p.name}
                </span>
                {active === p.id && multiple && (
                  <span className="muted">{restore ? '恢复后打开' : '默认打开'}</span>
                )}
                {!multiple && !restore && total > 0 && <span className="muted">原件 {size(total)}</span>}
              </span>
              <span className="muted">{summary(p, false)}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
    </div>
  )
}
