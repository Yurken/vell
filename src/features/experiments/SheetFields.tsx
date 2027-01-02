import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import { columnLabels, type ReviewedRow } from './sheetReview'
import { statusOf } from './runMetadata'
import type { ColumnRole, RunSheet } from './shared'
import type { useSheetReview } from './useSheetReview'

export function SheetColumns({
  sheet,
  state,
}: {
  sheet: RunSheet
  state: ReturnType<typeof useSheetReview>
}) {
  const { roles, assign, defaults, updateDefaults } = state
  const name = sheet.headers[roles.indexOf('name')]
  const results = sheet.headers.filter((_, i) => roles[i] === 'result')
  return (
    <details className="exp-map">
      <summary>
        列映射 · {name || '文件名与序号'} · {results.length} 个结果列
      </summary>
      <div className="exp-map-list">
        {sheet.headers.map((h, i) => (
          <label key={i} className="row">
            <span className="fill cut" title={h}>
              {h}
            </span>
            <span className="fill cut muted" title={sheet.rows[0]?.[i]}>
              {sheet.rows[0]?.[i] || '—'}
            </span>
            <select
              className="field"
              aria-label={'映射 · ' + h}
              value={roles[i]}
              onChange={(e) => assign(i, e.target.value as ColumnRole)}
            >
              {Object.entries(columnLabels).map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="row">
        <label className="fill">
          缺省分组
          <input
            className="field"
            value={defaults.group}
            onChange={(e) => updateDefaults({ ...defaults, group: e.target.value })}
          />
        </label>
        <label className="fill">
          缺省单位
          <input
            className="field"
            value={defaults.unit}
            onChange={(e) => updateDefaults({ ...defaults, unit: e.target.value })}
          />
        </label>
      </div>
    </details>
  )
}

type Props = {
  row: ReviewedRow
  sheet: RunSheet
  roles: ColumnRole[]
  close: () => void
  fix: (row: ReviewedRow, values?: string[]) => void
}
export function SheetRow({ row, sheet, roles, close, fix }: Props) {
  const [values, setValues] = useState(() => roles.map((_, i) => row.values[i] ?? ''))
  const extra = row.values.slice(roles.length)
  return (
    <TaskPanel title={'核对第 ' + (row.index + 1) + ' 条记录'} onClose={close}>
      <div className="stack exp-map-edit">
        {row.error && <span className="red">{row.error}</span>}
        {!!extra.length && (
          <span className="hint">
            <strong>多出的 {extra.length} 列仅保留在原始日志中。</strong>请核对字段位置。
          </span>
        )}
        <details>
          <summary>原始记录</summary>
          <pre className="exp-log">{sheet.original[row.index + 1]}</pre>
        </details>
        {roles.map((role, i) => {
          const value = values[i]
          const change = (next: string) => setValues(values.map((v, j) => (j === i ? next : v)))
          return (
            <label key={i} className="stack">
              <span>
                {sheet.headers[i]} · {columnLabels[role]}
              </span>
              {role === 'status' ? (
                <select
                  className="field"
                  aria-label={sheet.headers[i]}
                  value={statusOf(value) ?? value}
                  onChange={(e) => change(e.target.value)}
                >
                  <option value="">未填写</option>
                  {value && !statusOf(value) && <option value={value}>{value} · 未识别</option>}
                  {['计划中', '已记录', '失败'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              ) : (
                <textarea
                  rows={value.includes('\n') ? 3 : 1}
                  className="field"
                  aria-label={sheet.headers[i]}
                  value={value}
                  onChange={(e) => change(e.target.value)}
                />
              )}
            </label>
          )
        })}
      </div>
      <div className="actions">
        {row.fixed && (
          <button className="ghost" onClick={() => fix(row)}>
            还原原始行
          </button>
        )}
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          onClick={() =>
            fix(
              row,
              values.map((v) => v.trim()),
            )
          }
        >
          保存修正
        </button>
      </div>
    </TaskPanel>
  )
}
