import { NotebookPen, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { ToolbarIcon } from '../../../shared/ToolbarButton'
import { displayNumber, knownOperation, runTrial, samples, type TrialCell } from './trialOps'
import './trial.css'

type TrialProps = { operation: string; onRecord?: (text: string) => void }

export function Trial({ operation, onRecord }: TrialProps) {
  return <TrialPane key={operation} operation={operation} onRecord={onRecord} />
}

function TrialPane({ operation, onRecord }: TrialProps) {
  const [op, setOp] = useState(knownOperation(operation) ? operation : '')
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [gateMatrix, setGateMatrix] = useState(false)
  const [probe, setProbe] = useState('')
  const sample = knownOperation(op) ? samples[op] : undefined
  const trial = knownOperation(op) ? runTrial(op, edits, gateMatrix) : undefined
  const output = trial?.output
  const outputs: [string, TrialCell[][]][] = output ? Object.entries(output) : []
  const selected =
    outputs.flatMap(([, rows]) => rows.flat()).find((cell) => cell.id === probe) ?? output?.Y[0][0]

  function reset() {
    setEdits({})
    setProbe('')
    setGateMatrix(false)
  }

  function record() {
    if (!sample || !selected || !trial || !onRecord) return
    const inputs = trial.fields.map(({ name, cells }) => {
      const values = cells.map((row) => row.map((cell) => cell.value))
      const vector = name === 'ids' || name === 'b'
      const scalar = name === 'scale' || (name === 'g' && !gateMatrix)
      return name + ' = ' + JSON.stringify(scalar ? values[0][0] : vector ? values[0] : values)
    })
    const results = outputs.map(([name, rows]) => {
      const values = rows.map((row) => row.map((cell) => Number(displayNumber(cell.value))))
      return name + ' ≈ ' + JSON.stringify(values)
    })
    const title = `示例试算 · ${sample.title} · ${sample.formula}`
    onRecord([title, ...inputs, ...results, selected.derivation].join('\n'))
  }

  function result(name: string, rows: TrialCell[][]) {
    return (
      <div className="trial-matrix" key={name}>
        <span>{name === 'P' ? '权重 P' : '输出 Y'}</span>
        <div
          className="trial-grid"
          style={{ gridTemplateColumns: `repeat(${rows[0].length}, minmax(0, 1fr))` }}
        >
          {rows.flat().map((cell) => (
            <button
              type="button"
              key={cell.id}
              aria-label={cell.id + ' = ' + displayNumber(cell.value)}
              aria-pressed={selected?.id === cell.id}
              data-source={selected?.sources.includes(cell.id)}
              onClick={() => setProbe(cell.id)}
            >
              {displayNumber(cell.value)}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="rd-trial">
      <div className="row">
        <select
          className="field fill"
          aria-label="选择算子"
          value={op}
          onChange={(event) => {
            reset()
            setOp(event.target.value)
          }}
        >
          <option value="" disabled>
            选择算子
          </option>
          {Object.entries(samples).map(([key, spec]) => (
            <option key={key} value={key}>
              {spec.title}
            </option>
          ))}
        </select>
        <span className="muted">示例数值</span>
        <ToolbarIcon label="恢复示例" disabled={!sample} onClick={reset}>
          <RotateCcw />
        </ToolbarIcon>
        {onRecord && (
          <ToolbarIcon label="记入旁注" disabled={!selected} onClick={record}>
            <NotebookPen />
          </ToolbarIcon>
        )}
      </div>
      {sample && <div className="trial-formula">{sample.formula}</div>}
      {op === 'gate' && (
        <label className="row">
          <input
            type="checkbox"
            checked={gateMatrix}
            onChange={(event) => setGateMatrix(event.target.checked)}
          />
          逐元素门控
        </label>
      )}
      {trial?.fields.map(({ name, cells }) => (
        <div className="trial-matrix" key={name}>
          <span>{name}</span>
          <div
            className="trial-grid"
            style={{ gridTemplateColumns: `repeat(${cells[0].length}, minmax(0, 1fr))` }}
          >
            {cells.flat().map((cell) => (
              <input
                key={cell.id}
                type="text"
                inputMode="decimal"
                spellCheck={false}
                autoComplete="off"
                maxLength={24}
                aria-label={cell.id}
                aria-invalid={cell.invalid}
                data-source={selected?.sources.includes(cell.id)}
                value={cell.text}
                onFocus={(event) => event.target.select()}
                onChange={(event) => setEdits({ ...edits, [cell.id]: event.target.value })}
              />
            ))}
          </div>
        </div>
      ))}
      {trial && (
        <div className="trial-results">
          {trial.error && (
            <span className="red" role="status">
              {trial.error}
            </span>
          )}
          {outputs.map(([name, rows]) => result(name, rows))}
          {selected && (
            <div className="trial-derivation" role="status">
              {selected.derivation}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
