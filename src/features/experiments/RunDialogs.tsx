import './experiments.css'
import { useMemo, useState } from 'react'
import type { Project, Run, Source } from '../../shared/model'
import { Cite, Dialog } from '../../shared/ui'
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
              nameIndex !== i && (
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
        <div className="muted">未勾选的列记入参数。每条记录保留原始行。</div>
        <dl className="exp-summary">
          <dt>首条记录</dt>
          <dd>{rows[0].name}</dd>
          <dt>参数</dt>
          <dd>{rows[0].config || '—'}</dd>
          <dt>结果</dt>
          <dd>{rows[0].result || '—'}</dd>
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

export function RecordDialog({
  project,
  record,
  onClose,
  onSave,
}: {
  project: Project
  record: RunInput
  onClose: () => void
  onSave: (row: RunInput) => void
}) {
  const [run, setRun] = useState(record)
  const notes = project.notes.filter((note) => note.source)
  const [noteId, setNoteId] = useState(record.source ? 'initial' : '')
  function choose(id: string) {
    setNoteId(id)
    setRun({ ...run, source: id === 'initial' ? record.source : notes.find((n) => n.id === id)?.source })
  }
  return (
    <Dialog title={'id' in record ? '编辑实验' : '记录实验'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (run.name.trim())
            onSave({ ...run, name: run.name.trim(), config: run.config.trim(), result: run.result.trim() })
        }}
      >
        <label>
          实验名称
          <input
            className="field"
            data-focus
            required
            value={run.name}
            onChange={(e) => setRun({ ...run, name: e.target.value })}
          />
        </label>
        <label>
          参数
          <textarea
            className="field"
            rows={2}
            value={run.config}
            placeholder="模型、数据集、参数、随机种子"
            onChange={(e) => setRun({ ...run, config: e.target.value })}
          />
        </label>
        <label>
          结果
          <textarea
            className="field"
            rows={3}
            value={run.result}
            placeholder="如 准确率 = 81.2%"
            onChange={(e) => setRun({ ...run, result: e.target.value })}
          />
        </label>
        {(notes.length > 0 || record.source) && (
          <label>
            关联摘录
            <select className="field" value={noteId} onChange={(e) => choose(e.target.value)}>
              <option value="">无</option>
              {record.source && <option value="initial">原有出处 · 第 {record.source.page} 页</option>}
              {notes.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.text.slice(0, 56)} · 第 {n.source!.page} 页
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          运行日志
          <textarea
            className="field exp-log"
            rows={3}
            value={run.log}
            onChange={(e) => setRun({ ...run, log: e.target.value })}
          />
        </label>
        <div className="actions">
          <button className="btn" type="button" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={!run.name.trim()}>
            保存记录
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function RunDetails({
  project,
  run,
  openSource,
}: {
  project: Project
  run: Run
  openSource: (s: Source) => void
}) {
  return (
    <div className="stack">
      <dl className="exp-summary">
        <dt>实验名称</dt>
        <dd>{run.name}</dd>
        <dt>记录时间</dt>
        <dd>{new Date(run.created).toLocaleString('zh-CN')}</dd>
        <dt>参数</dt>
        <dd>{run.config || '—'}</dd>
        <dt>结果</dt>
        <dd>{run.result || '未记录'}</dd>
      </dl>
      {run.source && <Cite project={project} source={run.source} onOpen={openSource} />}
      {run.log && (
        <details>
          <summary>运行日志</summary>
          <pre className="exp-log">{run.log}</pre>
        </details>
      )}
    </div>
  )
}
