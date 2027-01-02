import { useState } from 'react'
import type { Project, Run } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { trackedRuns } from '../submission/supplementTrack'
import { hasResult } from './comparisonData'
import type { useSupplement } from './useSupplement'

type Props = {
  project: Project
  flow: ReturnType<typeof useSupplement>
  names: Map<string, string>
  results: Run[]
  openRelated: (id: string) => void
}

function label(run: Run, names: Props['names']) {
  return (run.status ?? '已记录') + ' · ' + (names.get(run.id) ?? run.name)
}

function progress(run: Run, results: Run[]) {
  if (run.status === '计划中') return '待登记结果'
  if (run.status === '失败') return '待复跑'
  if (!hasResult(run)) return '缺少实测结果'
  return results.some((item) => item.id === run.id) ? '待核对结果' : '已在回复中引用'
}

function Progress({
  runs,
  names,
  results,
  openRelated,
}: Pick<Props, 'names' | 'results' | 'openRelated'> & { runs: Run[] }) {
  const [id, choose] = useState('')
  const current = runs.find((run) => run.id === id) ?? runs[0]
  return (
    <>
      <span className="muted">{progress(current, results)}</span>
      {runs.length > 1 && (
        <select
          className="field fill"
          aria-label="跟踪记录"
          value={current.id}
          onChange={(event) => choose(event.target.value)}
        >
          {runs.map((run) => (
            <option key={run.id} value={run.id}>
              {label(run, names)}
            </option>
          ))}
        </select>
      )}
      <button className="btn" onClick={() => openRelated(current.id)}>
        查看进度
      </button>
    </>
  )
}

export function SupplementTrack({ project, flow, names, results, openRelated }: Props) {
  const task = flow.status?.task
  if (!task) return null
  const roots = project.runs.filter((run) => run.status === '计划中' || run.status === '失败')
  if (!task.planRunId && !roots.length) return null
  const runs = trackedRuns(project)
  const { pending, requestTrack, confirmTrack, cancelTrack } = flow
  const progressView = runs?.length ? (
    <Progress
      key={JSON.stringify([task.id, task.planRunId, runs[0].id])}
      runs={runs}
      results={results}
      names={names}
      openRelated={openRelated}
    />
  ) : null
  return (
    <>
      <div className="row wrap exp-tracking">
        <label className="row fill">
          跟踪实验
          <select
            className="field fill"
            aria-label="跟踪实验"
            value={task.planRunId ?? ''}
            onChange={(event) => requestTrack(event.target.value, event.target.selectedOptions[0].text)}
          >
            {!task.planRunId && <option value="">选择计划或失败记录</option>}
            {runs?.length === 0 && <option value={task.planRunId}>跟踪记录已失效</option>}
            {roots
              .filter((run) => runs?.length !== 0 || run.id !== task.planRunId)
              .map((run) => (
                <option key={run.id} value={run.id}>
                  {label(run, names)}
                </option>
              ))}
          </select>
        </label>
        {runs?.length === 1 && progressView}
        {task.planRunId && (
          <button className="ghost" onClick={() => requestTrack('', '')}>
            解除跟踪
          </button>
        )}
      </div>
      {runs && runs.length > 1 && <div className="row wrap exp-tracking">{progressView}</div>}
      {pending && (
        <TaskPanel title="更改实验跟踪" onClose={cancelTrack}>
          <span>{pending.planRunId ? '将跟踪「' + pending.label + '」。' : '解除这条意见的实验跟踪？'}</span>
          {pending.previousCandidateId && <span>已选结果将清空，原回复和实验记录保留。</span>}
          <div className="actions">
            <button className="btn" onClick={cancelTrack}>
              取消
            </button>
            <button className="btn primary" onClick={confirmTrack}>
              {pending.planRunId ? '确认更改' : '确认解除'}
            </button>
          </div>
        </TaskPanel>
      )}
    </>
  )
}
