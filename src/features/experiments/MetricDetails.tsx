import { lazy, Suspense, useState } from 'react'
import type { Project, Source } from '../../shared/model'
import { displayValue, type MetricRecord } from './metricMath'
import { metricEdited, observationChanged } from './metricEvidence'
import './metricDetails.css'

const RunPreview = lazy(() => import('./RunPreview').then((m) => ({ default: m.RunPreview })))

type Props = {
  project: Project
  report: MetricRecord
  text: string
  openRun?: (id: string) => void
  openSource: (s: Source) => void
}
export default function MetricDetails({ project, report, text, openRun, openSource }: Props) {
  const [visible, show] = useState(false)
  const [selected, select] = useState<string>()
  const runs = visible ? new Map(project.runs.map((run) => [run.id, run])) : undefined
  const preview = selected && runs?.get(selected)
  const included = report.rows.filter((row) => !row.reason)
  const edited = metricEdited(report, text)
  return (
    <details className="exp-origin metric-details" onToggle={(event) => show(event.currentTarget.open)}>
      <summary>
        汇总明细 · 纳入 {included.length}/{report.rows.length} 次
        {edited && <span className="red"> · 数值或单位待核对</span>}
      </summary>
      {visible && (
        <>
          <div className="metric-basis">
            <strong>
              {report.metric} · {displayValue(report, report.unit)}
            </strong>
            <span>
              {report.rule} · {report.group}
            </span>
          </div>
          <div className="exp-table-wrap">
            <table className="exp-table" aria-label="汇总明细">
              <thead>
                <tr>
                  {['实验', '观测值', '样本数', '随机种子', '纳入情况'].map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => {
                  const current = runs?.get(row.id)
                  const status = !current
                    ? '当前记录缺失'
                    : observationChanged(report, row, current)
                      ? '当前记录已变化'
                      : ''
                  return (
                    <tr key={row.id}>
                      <td>
                        {current ? (
                          <button
                            className="exp-link"
                            aria-label={'实验 · ' + row.name}
                            onClick={() => (openRun ? openRun(row.id) : select(row.id))}
                          >
                            {row.name}
                          </button>
                        ) : (
                          row.name
                        )}
                        {status && <span className="muted">{status}</span>}
                      </td>
                      <td>{row.reading ? String(row.reading.value) + row.reading.unit : '—'}</td>
                      <td>{row.sampleCount ?? '—'}</td>
                      <td>{row.seed || '—'}</td>
                      <td>{row.reason || '纳入'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {preview && (
            <Suspense fallback={null}>
              <RunPreview
                project={project}
                run={preview}
                openSource={openSource}
                onClose={() => select(undefined)}
              />
            </Suspense>
          )}
        </>
      )}
    </details>
  )
}
