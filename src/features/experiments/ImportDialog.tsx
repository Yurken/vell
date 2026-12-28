import { useMemo, useState } from 'react'
import { Dialog } from '../../shared/ui'
import { isMetadata } from './runMetadata'
import { defaultSheetColumns, runInputs, type RunInput, type RunSheet } from './shared'

export function ImportDialog({
  sheet,
  onClose,
  onSave,
}: {
  sheet: RunSheet
  onClose: () => void
  onSave: (rows: RunInput[]) => void
}) {
  const [{ nameIndex, resultIndices }, setColumns] = useState(() => defaultSheetColumns(sheet.headers))
  const rows = useMemo(() => runInputs(sheet, nameIndex, resultIndices), [sheet, nameIndex, resultIndices])
  return (
    <Dialog title="导入实验记录" onClose={onClose}>
      <div className="stack">
        <div className="row">
          <span className="fill cut">{sheet.filename}</span>
          <span className="muted">{rows.length} 条</span>
        </div>
        <label>
          实验名称
          <select
            data-focus
            className="field"
            value={nameIndex}
            onChange={(e) => {
              const index = Number(e.target.value)
              setColumns({ nameIndex: index, resultIndices: resultIndices.filter((i) => i !== index) })
            }}
          >
            <option value={-1}>文件名与序号</option>
            {sheet.headers.map((key, i) => (
              <option value={i} key={i}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="exp-columns">
          <legend>结果列</legend>
          {sheet.headers.map(
            (key, i) =>
              nameIndex !== i &&
              !isMetadata(key) && (
                <label key={i} className="row">
                  <input
                    type="checkbox"
                    checked={resultIndices.includes(i)}
                    onChange={(e) =>
                      setColumns({
                        nameIndex,
                        resultIndices: e.target.checked
                          ? [...resultIndices, i]
                          : resultIndices.filter((v) => v !== i),
                      })
                    }
                  />
                  {key}
                </label>
              ),
          )}
        </fieldset>
        <div className="muted">状态和复现条件单独保存，其他未勾选列记入参数。</div>
        <dl className="exp-summary">
          <dt>首条记录</dt>
          <dd>{rows[0].name}</dd>
          {rows[0].status && (
            <>
              <dt>状态</dt>
              <dd>{rows[0].status}</dd>
            </>
          )}
          {rows[0].group && (
            <>
              <dt>分组</dt>
              <dd>{rows[0].group}</dd>
            </>
          )}
          {rows[0].reported && (
            <>
              <dt>论文报告值</dt>
              <dd>{rows[0].reported}</dd>
            </>
          )}
          <dt>参数</dt>
          <dd>{rows[0].config || '—'}</dd>
          <dt>
            {rows[0].status === '失败' ? '中断前记录' : rows[0].status === '计划中' ? '预期结果' : '结果'}
          </dt>
          <dd>{rows[0].result || '—'}</dd>
          {rows[0].interpretation && (
            <>
              <dt>研究者解释</dt>
              <dd>{rows[0].interpretation}</dd>
            </>
          )}
        </dl>
        <div className="actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={() => onSave(rows)}>
            导入 {rows.length} 条
          </button>
        </div>
      </div>
    </Dialog>
  )
}
