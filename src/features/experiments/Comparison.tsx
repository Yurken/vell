import { useState } from 'react'
import { ChartSpline } from 'lucide-react'
import type { EditProject, Go, Run, Prepare } from '../../shared/model'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { download } from '../../shared/files'
import { analysisRequest, comparisonCSV, comparisonRows, hasResult } from './comparisonData'
import { sharedMetrics } from './shared'
import { createComparisonPlot, checkPlotLimit, addPlot } from '../plots/model'

export function Comparison({
  runs,
  selected,
  clear,
  prepare,
  insert,
  edit,
  go,
  notify,
}: {
  runs: Run[]
  selected?: string
  clear: () => void
  prepare: Prepare
  insert: () => void
  edit: EditProject
  go: Go
  notify: (text: string) => void
}) {
  const [differences, setDifferences] = useState(false)
  const rows = comparisonRows(runs).filter((row) => !differences || row.changed)
  const recorded = runs.every(hasResult)
  const options = sharedMetrics(runs)
  const metric = options.find((m) => m.name === selected) ?? options[0]
  const max = metric && Math.max(...metric.entries.map((e) => e.value))
  const showBars = max > 0 && metric.entries.every((e) => e.value >= 0)

  function plotComparison() {
    try {
      const plot = createComparisonPlot(runs, metric.name)
      edit((p) => {
        checkPlotLimit(p, plot)
        addPlot(p, plot)
      })
      go('plots')
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法绘制对比图，请重试。')
    }
  }
  return (
    <section className="exp-comparison" aria-label="实验对比">
      <div className="row wrap">
        <h2 className="fill">对比 · {runs.length} 组</h2>
        {options.length > 1 && (
          <select
            className="field"
            aria-label="对比指标"
            value={metric.name}
            onChange={(e) => {
              const name = e.target.value
              edit((p) => {
                p.compareMetric = name
              })
            }}
          >
            {options.map((m) => (
              <option key={m.name}>{m.name}</option>
            ))}
          </select>
        )}
        {metric && (
          <ToolbarIcon label="绘制对比图" onClick={plotComparison}>
            <ChartSpline />
          </ToolbarIcon>
        )}
        <button className="btn" onClick={clear}>
          清除选择
        </button>
      </div>
      {metric && (
        <figure className="exp-plot">
          <figcaption>{metric.name}</figcaption>
          {metric.entries.map((entry, i) => (
            <div className="row" key={runs[i].id}>
              <span className="cut" title={runs[i].name}>
                {runs[i].name}
              </span>
              <div className="fill">
                {showBars && <div style={{ width: (entry.value / max) * 100 + '%' }} />}
              </div>
              <span>{entry.label}</span>
            </div>
          ))}
        </figure>
      )}
      <div className="exp-table-wrap">
        <table className="exp-table">
          <thead>
            <tr>
              <th>实验</th>
              {runs.map((r) => (
                <th key={r.id}>{r.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th>{row.label}</th>
                {row.cells.map((cell, i) => (
                  <td key={runs[i].id}>{cell || '—'}</td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={runs.length + 1}>记录字段一致</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="row wrap exp-actions">
        <label className="row">
          <input type="checkbox" checked={differences} onChange={(e) => setDifferences(e.target.checked)} />
          只看差异
        </label>
        <div className="fill" />
        <button className="btn" onClick={() => download('实验对比.csv', comparisonCSV(runs), 'text/csv')}>
          导出对比 CSV
        </button>
        <button className="btn" onClick={() => prepare(analysisRequest(runs))}>
          分析对比
        </button>
        <button className="btn primary" disabled={!recorded} onClick={insert}>
          对比写入文稿
        </button>
      </div>
      {!recorded && <p className="muted">仅已记录且有结果的实验可写入正文。</p>}
    </section>
  )
}
