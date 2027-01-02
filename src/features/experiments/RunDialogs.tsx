import './experiments.css'
import { useRecordDraft } from './useRecordDraft'
import { RunSources } from './RunSources'
import { OutcomeInput } from './OutcomeInput'
import type { Project, Run } from '../../shared/model'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { RunConditions } from './RunConditions'
export { RunDetails } from './RunDetails'
import type { RunInput } from './shared'

export function RecordDialog({
  project,
  planning,
  plan,
  record,
  onClose,
  onSave,
}: {
  project: Project
  planning?: boolean
  plan?: Run
  record: RunInput
  onClose: () => void
  onSave: (row: RunInput) => string | void
}) {
  const { run, setRun, status, error, submit } = useRecordDraft(record, onSave)
  return (
    <TaskPanel
      draft={{ ...run, status: run.status ?? '已记录' }}
      title={plan ? '登记结果' : planning ? '筹备实验' : 'id' in record ? '编辑实验' : '记录实验'}
      onClose={onClose}
    >
      {plan && <OutcomeInput plan={plan} run={run} change={setRun} />}
      <form className="stack" onSubmit={submit}>
        {record.retry && !('id' in record) && (
          <span className="hint">
            沿用上次条件。<strong>仅创建记录，不执行代码。</strong>
          </span>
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
            {!run.outcome && <option>计划中</option>}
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
        {!run.outcome && !!project.plans?.length && (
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
        <RunSources record={record} project={project} planning={planning} run={run} setRun={setRun} />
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
    </TaskPanel>
  )
}
