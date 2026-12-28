import { useState } from 'react'
import type { Run } from '../../shared/model'
import { sharedMetrics } from './shared'

export function Comparison({ runs, clear }: { runs: Run[]; clear: () => void }) {
  const [selected, setSelected] = useState('')
  const options = sharedMetrics(runs)
  const metric = options.find((m) => m.name === selected) ?? options[0]
  const max = metric && Math.max(...metric.entries.map((e) => e.value))
  const showBars = max > 0 && metric.entries.every((e) => e.value >= 0)
  return (
    <section className="exp-comparison" aria-label="实验对比">
      <div className="row">
        <h2 className="fill">对比 · {runs.length} 组</h2>
        {options.length > 1 && (
          <select
            className="field"
            aria-label="对比指标"
            value={metric.name}
            onChange={(e) => setSelected(e.target.value)}
          >
            {options.map((m) => (
              <option key={m.name}>{m.name}</option>
            ))}
          </select>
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
            <tr>
              <th>参数</th>
              {runs.map((r) => (
                <td key={r.id}>{r.config || '—'}</td>
              ))}
            </tr>
            <tr>
              <th>结果</th>
              {runs.map((r) => (
                <td key={r.id}>{r.result || '未记录'}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  )
}
