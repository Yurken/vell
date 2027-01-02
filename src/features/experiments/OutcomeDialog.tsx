import { CancelEdit, TaskPanel } from '../../shared/ui'
import type { RunInput } from './shared'
import { useOutcomeImport } from './useOutcomeImport'
import './outcomeImport.css'

type Controls = ReturnType<typeof useOutcomeImport>
function Source({ input, text, problem, reading, paste, load }: Controls) {
  return (
    <>
      <div className="row wrap">
        <input
          ref={input}
          type="file"
          hidden
          aria-label="结果表文件"
          accept=".csv,.tsv"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void load(file)
          }}
        />
        <button type="button" className="btn" disabled={reading} onClick={() => input.current?.click()}>
          {reading ? '读取中…' : '选择结果文件'}
        </button>
        <span className="hint">CSV 或 TSV · 2 MiB 以内</span>
      </div>
      <textarea
        className="field"
        rows={7}
        aria-label="粘贴结果表"
        data-focus
        value={text}
        onChange={(e) => paste(e.target.value)}
        readOnly={reading}
        placeholder="或粘贴含表头的电子表格选区"
      />
      {problem && (
        <span className="red" role="alert">
          {problem}
        </span>
      )}
      <div className="actions">
        <CancelEdit />
        <button
          className="btn primary"
          type="button"
          disabled={reading || !text.trim()}
          onClick={() => void load()}
        >
          预览结果
        </button>
      </div>
    </>
  )
}

function Rows({ table, rowIndex, choose }: Controls) {
  if (!table) return null
  return (
    <>
      <div className="row">
        <span className="cut fill" title={table.source}>
          {table.source}
        </span>
        <span className="muted">
          可选 {table.rows.filter((r) => !r.issue).length} / {table.rows.length} 条
        </span>
      </div>
      <div className="exp-table-wrap">
        <table className="exp-table" aria-label="结果表预览">
          <thead>
            <tr>
              <th>运行</th>
              <th>观测值</th>
            </tr>
          </thead>
          <tbody>
            {table.rows.map(({ name, fields, issue }, index) => {
              const metrics = fields.filter((f) => f.kind === 'metric')
              const title = '第 ' + (index + 1) + ' 条' + (name ? ' · ' + name : '')
              return (
                <tr key={index}>
                  <td>
                    <label className="row" title={title}>
                      <input
                        type="radio"
                        name="outcome-row"
                        disabled={!!issue}
                        checked={index === rowIndex}
                        onChange={() => choose(index)}
                      />
                      <span className="cut">{title}</span>
                    </label>
                  </td>
                  <td>
                    {issue ? (
                      <span className="muted">{issue}</span>
                    ) : (
                      <span>
                        {metrics
                          .slice(0, 2)
                          .map((m) => m.label + ' = ' + m.value)
                          .join(' · ')}
                        {metrics.length > 2 && ' 等 ' + metrics.length + ' 项'}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Fields({ row, toggle, indices }: Controls) {
  if (!row) return null
  return (
    <>
      <fieldset className="exp-columns">
        <legend>选择要填入的字段</legend>
        {row.fields.map(({ index, kind, label, value }) => (
          <label className="row" key={index}>
            <input
              type="checkbox"
              aria-label={(kind === 'metric' ? '填入指标 ' : '填入') + label}
              checked={indices.includes(index)}
              onChange={() => toggle(index)}
            />
            {label} · {value}
          </label>
        ))}
      </fieldset>
      {row.notice && <span className="muted">{row.notice}</span>}
    </>
  )
}

type Props = { apply: (patch: Partial<RunInput>) => void; close: () => void }
export default function OutcomeDialog({ apply, close }: Props) {
  const controls = useOutcomeImport()
  const { draft, table, back, patch } = controls
  function fill() {
    if (!patch) return
    apply(patch)
    close()
  }
  return (
    <TaskPanel placement="wide" title="从结果表填入" draft={draft} onClose={close}>
      <div className="stack exp-outcome">
        {!table ? (
          <Source {...controls} />
        ) : (
          <>
            <Rows {...controls} />
            <Fields {...controls} />
            <div className="actions">
              <button type="button" className="btn" onClick={back}>
                返回
              </button>
              <button type="button" className="btn primary" disabled={!patch} onClick={fill}>
                填入所选字段
              </button>
            </div>
          </>
        )}
      </div>
    </TaskPanel>
  )
}
