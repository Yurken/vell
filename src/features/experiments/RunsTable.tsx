import { FilePenLine } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import type { Project, Run } from '../../shared/model'
import { hasResult } from './comparisonData'

type Props = {
  project: Project
  choose: (id: string) => void
  setDetailId: (id: string) => void
  onInsertRun: (run: Run) => void
}
export function RunsTable({ project, choose, setDetailId, onInsertRun }: Props) {
  const ids = project.compareRuns ?? []
  return (
    <table className="exp-table exp-runs">
      <thead>
        <tr>
          <th aria-label="对比" />
          <th>实验名称</th>
          <th>参数</th>
          <th>结果</th>
          <th aria-label="用于文稿" />
        </tr>
      </thead>
      <tbody>
        {project.runs.map((r) => (
          <tr key={r.id}>
            <td>
              <input
                type="checkbox"
                aria-label={'对比 ' + r.name}
                checked={ids.includes(r.id)}
                onChange={() => choose(r.id)}
              />
            </td>
            <td>
              <button className="exp-link" onClick={() => setDetailId(r.id)}>
                {r.name}
              </button>
              {(r.previousId || !!r.attachments?.length) && (
                <small className="muted">
                  {[
                    r.previousId && (r.outcome ? '按计划登记' : r.retry ? '复跑' : '修订版'),
                    r.attachments?.length && '附件 ' + r.attachments.length,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
            </td>
            <td>
              <span>{r.config || '—'}</span>
            </td>
            <td>
              <span className={r.status === '失败' ? 'red' : undefined}>
                {r.status === '失败'
                  ? '失败' + (r.failure ? ' · ' + r.failure : '')
                  : r.status === '计划中'
                    ? '计划中'
                    : hasResult(r)
                      ? r.result
                      : '未记录'}
              </span>
            </td>
            <td>
              {hasResult(r) && (
                <IconButton label={r.name + ' · 用于文稿'} onClick={() => onInsertRun(r)}>
                  <FilePenLine />
                </IconButton>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
