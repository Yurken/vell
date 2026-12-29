import './experiments.css'
import { useState } from 'react'
import type { Project, Run } from '../../shared/model'
import { CancelEdit, Dialog } from '../../shared/ui'
import { RunConditions } from './RunConditions'
export { RunDetails } from './RunDetails'
import type { RunInput } from './shared'

export function RecordDialog({
  project,
  planning,
  record,
  onClose,
  onSave,
}: {
  project: Project
  planning?: boolean
  record: RunInput
  onClose: () => void
  onSave: (row: RunInput) => string | void
}) {
  const [run, setRun] = useState(record)
  const [error, setError] = useState('')
  const [drafts, setDrafts] = useState<Partial<Record<NonNullable<Run['status']>, string>>>({})
  function status(next: NonNullable<Run['status']>) {
    const current = run.status ?? '已记录'
    setDrafts({ ...drafts, [current]: run.result })
    setRun({ ...run, status: next, result: drafts[next] ?? '' })
  }
  const notes = project.notes.filter((note) => note.source)
  const [noteId, setNoteId] = useState(record.source ? 'initial' : '')
  function choose(id: string) {
    setNoteId(id)
    setRun({ ...run, source: id === 'initial' ? record.source : notes.find((n) => n.id === id)?.source })
  }
  return (
    <Dialog
      draft={{ ...run, status: run.status ?? '已记录' }}
      title={planning ? '筹备实验' : 'id' in record ? '编辑实验' : '记录实验'}
      onClose={onClose}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (run.name.trim()) {
            const issue = onSave({
              ...run,
              name: run.name.trim(),
              config: run.config.trim(),
              result: run.result.trim(),
              failure: run.status === '失败' ? run.failure?.trim() : undefined,
            })
            if (issue) setError(issue)
          }
        }}
      >
        {record.retry && !('id' in record) && (
          <span className="muted">沿用上次条件。仅创建记录，不执行代码。</span>
        )}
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
            disabled={planning}
            value={run.status ?? '已记录'}
            onChange={(e) => status(e.target.value as NonNullable<Run['status']>)}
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
            rows={planning ? 5 : 2}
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
        {planning && record.source && <div className="muted">复现提纲 · 第 {record.source.page} 页</div>}
        {!planning && (notes.length > 0 || record.source) && (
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
        {run.source?.quote && <blockquote className="quote">{run.source.quote}</blockquote>}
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
        {error && (
          <span className="red" role="alert">
            {error}
          </span>
        )}
        <div className="actions">
          <CancelEdit />
          <button className="btn primary" disabled={!run.name.trim()}>
            保存记录
          </button>
        </div>
      </form>
    </Dialog>
  )
}
