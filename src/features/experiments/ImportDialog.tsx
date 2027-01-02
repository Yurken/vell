import { TaskPanel } from '../../shared/ui'
import { SheetColumns, SheetRow } from './SheetFields'
import { scopes, useSheetReview, type ImportProps } from './useSheetReview'
import type { RunInput } from './shared'
import './imports.css'

function Conditions({ input: r }: { input: RunInput }) {
  const parts = [
    r.group,
    r.seed && !r.config.includes(r.seed) && '种子 ' + r.seed,
    r.sampleCount && '样本数 ' + r.sampleCount,
    r.unit && '单位 ' + r.unit,
    r.revision,
    r.environment,
    r.dataVersion,
    r.repository,
  ].filter(Boolean)
  return <div className="exp-row-text">{[parts.join(' · '), r.config].filter(Boolean).join('\n') || '—'}</div>
}

export function ImportDialog(props: ImportProps) {
  const { sheet, onClose } = props
  const state = useSheetReview(props)
  const {
    scope,
    sets,
    visible,
    setScope,
    review,
    setReview,
    chosen,
    checked,
    toggle,
    roles,
    correct,
    problem,
    apply,
    applied,
  } = state
  return (
    <TaskPanel placement="wide" title="导入实验记录" onClose={onClose}>
      <div className="stack exp-sheet">
        <div className="row">
          <span className="fill cut" title={sheet.filename}>
            {sheet.filename}
          </span>
          <span className="muted">
            {sheet.rows.length} 条{applied > 0 && ' · 已导入 ' + applied + ' 条'}
          </span>
        </div>
        <SheetColumns sheet={sheet} state={state} />
        {problem && (
          <span role="alert" className="red">
            {problem}
          </span>
        )}
        <div className="row wrap exp-sheet-filter">
          <select
            className="field"
            aria-label="预览范围"
            value={scope}
            onChange={(e) => setScope(e.target.value as typeof scope)}
          >
            {(Object.keys(scopes) as (keyof typeof scopes)[]).map((key) => (
              <option key={key} value={key}>
                {scopes[key]} · {sets[key].length}
              </option>
            ))}
          </select>
          <span className="fill" />
          <button className="ghost" onClick={state.onlyVisible} disabled={!visible.length}>
            仅选非重复项
          </button>
          <button className="ghost" onClick={state.clear} disabled={!chosen.length}>
            清除选择
          </button>
        </div>
        <div className="exp-table-wrap">
          <table className="exp-table" aria-label="实验导入预览">
            <thead>
              <tr>
                <th aria-label="选择导入" />
                <th>实验</th>
                <th>条件与参数</th>
                <th>结果与说明</th>
                <th aria-label="核对字段" />
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const { input: r, index } = row
                return (
                  <tr key={index}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'导入第 ' + (index + 1) + ' 条'}
                        checked={checked(row)}
                        disabled={!!row.error || !!problem}
                        onChange={() => toggle(row)}
                      />
                    </td>
                    <td>
                      <div className="exp-row-text">{r.name}</div>
                      {row.fixed && <div className="good">已修正</div>}
                      {row.error && <div className="red">{row.error}</div>}
                      {row.notice && <div className="muted">{row.notice}</div>}
                    </td>
                    <td>
                      <Conditions input={r} />
                    </td>
                    <td>
                      {r.status === '失败' && (
                        <div className="red exp-row-text">{r.failure || '失败原因待补充'}</div>
                      )}
                      <div className="exp-row-text">
                        {r.status === '计划中' ? '预期 · ' : r.status === '失败' ? '中断前 · ' : ''}
                        {r.result || '—'}
                      </div>
                      {r.reported && <div className="muted exp-row-text">论文报告值 · {r.reported}</div>}
                      {r.interpretation && <div className="muted exp-row-text">{r.interpretation}</div>}
                    </td>
                    <td>
                      <button
                        className="link"
                        aria-label={'核对第 ' + (index + 1) + ' 条'}
                        onClick={() => setReview(row)}
                      >
                        核对
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {!visible.length && <div className="empty">当前范围没有记录</div>}
        </div>
        <div className="row wrap">
          <span className="hint fill">
            {sets.errors.length > 0 ? (
              <>
                <strong>待修正 {sets.errors.length} 条。</strong>导入后可继续处理。
              </>
            ) : sets.duplicates.length ? (
              <>
                疑似重复 {sets.duplicates.length} 条，<strong>默认跳过。</strong>
              </>
            ) : (
              '仅新增记录'
            )}
          </span>
          <button className="btn" onClick={onClose}>
            {applied ? '完成' : '取消'}
          </button>
          <button className="btn primary" disabled={!chosen.length || !!problem} onClick={apply}>
            导入 {chosen.length} 条
          </button>
        </div>
      </div>
      {review && (
        <SheetRow sheet={sheet} roles={roles} row={review} close={() => setReview(undefined)} fix={correct} />
      )}
    </TaskPanel>
  )
}
