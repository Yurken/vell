import './experiments.css'
import { useState } from 'react'
import type { Project, Run, Source } from '../../shared/model'
import { Cite, Dialog } from '../../shared/ui'
import { ConditionValues, RunConditions } from './RunConditions'
import { SnapshotFiles } from './SnapshotFiles'
import type { RunInput } from './shared'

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
            onSave({
              ...run,
              name: run.name.trim(),
              config: run.config.trim(),
              result: run.result.trim(),
              failure: run.status === '失败' ? run.failure?.trim() : undefined,
            })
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
          实验状态
          <select
            className="field"
            value={run.status ?? '已记录'}
            onChange={(e) => setRun({ ...run, status: e.target.value as Run['status'] })}
          >
            <option>已记录</option>
            <option>计划中</option>
            <option>失败</option>
          </select>
        </label>
        {run.status === '失败' && (
          <label>
            失败原因
            <textarea
              rows={2}
              className="field"
              value={run.failure ?? ''}
              onChange={(e) => setRun({ ...run, failure: e.target.value })}
            />
          </label>
        )}
        {!!project.plans?.length && (
          <label>
            关联研究计划
            <select
              className="field"
              value={run.planId ?? ''}
              onChange={(e) => setRun({ ...run, planId: e.target.value || undefined })}
            >
              <option value="">无</option>
              {project.plans.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.kind} · {item.versions[0]?.text.slice(0, 60)}
                </option>
              ))}
            </select>
          </label>
        )}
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
          {run.status === '失败' ? '中断前记录' : run.status === '计划中' ? '预期结果' : '结果'}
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
        {run.source && <blockquote className="quote">{run.source.quote}</blockquote>}
        {!!project.codeSnapshots?.length && (
          <label>
            关联代码快照
            <select
              className="field"
              value={run.codeSnapshotId ?? ''}
              onChange={(e) => setRun({ ...run, codeSnapshotId: e.target.value || undefined })}
            >
              <option value="">无</option>
              {project.codeSnapshots.map((snapshot) => (
                <option key={snapshot.id} value={snapshot.id}>
                  {snapshot.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <RunConditions run={run} change={setRun} />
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
  const plan = project.plans?.find((item) => item.id === run.planId)
  const before = project.runs.find((item) => item.id === run.previousId)
  const snapshot = project.codeSnapshots?.find((item) => item.id === run.codeSnapshotId)
  return (
    <div className="stack">
      <dl className="exp-summary">
        <dt>实验名称</dt>
        <dd>{run.name}</dd>
        <dt>实验状态</dt>
        <dd>{run.status ?? '已记录'}</dd>
        {run.status === '失败' && (
          <>
            <dt>失败原因</dt>
            <dd>{run.failure || '待补充'}</dd>
          </>
        )}
        {plan && (
          <>
            <dt>研究计划</dt>
            <dd>{plan.versions[0]?.text}</dd>
          </>
        )}
        {before && (
          <>
            <dt>上一版</dt>
            <dd>{before.name}</dd>
          </>
        )}
        <dt>记录时间</dt>
        <dd>{new Date(run.created).toLocaleString('zh-CN')}</dd>
        <dt>参数</dt>
        <dd>{run.config || '—'}</dd>
        <ConditionValues run={run} />
        <dt>{run.status === '失败' ? '中断前记录' : run.status === '计划中' ? '预期结果' : '结果'}</dt>
        <dd>{run.result || '未记录'}</dd>
      </dl>
      {run.source && <Cite project={project} source={run.source} onOpen={openSource} />}
      {snapshot && (
        <details className="exp-code-inline">
          <summary>代码快照 · {snapshot.name}</summary>
          <SnapshotFiles snapshot={snapshot} />
        </details>
      )}
      {run.log && (
        <details>
          <summary>运行日志</summary>
          <pre className="exp-log">{run.log}</pre>
        </details>
      )}
    </div>
  )
}
