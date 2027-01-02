import { useState } from 'react'
import { duplicateRunNames } from '../experiments/runNames'
import { ConditionAccess } from './ConditionAccess'
import type { Project, Run, Source, EditProject, Submission } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { RunDetails } from '../experiments/RunDialogs'
import { hasResult } from '../experiments/comparisonData'
import { appendResult, type Comment } from './shared'

type RecordProps = { project: Project; openSource: (s: Source) => void }
export function ReviewRunDetails({
  project,
  run,
  openSource,
  close,
}: RecordProps & { run: Run; close: () => void }) {
  return (
    <TaskPanel title="运行记录" onClose={close}>
      <RunDetails project={project} run={run} openSource={openSource} />
    </TaskPanel>
  )
}

type Props = RecordProps & {
  entry: Submission
  edit: EditProject
  activate: () => void
  comment: Comment
  change: (fields: Partial<Omit<Comment, 'id'>>) => void
  supplement: () => void
}
export function ReviewRun({
  project,
  entry,
  edit,
  activate,
  openSource,
  comment,
  change,
  supplement,
}: Props) {
  const [view, show] = useState(false)
  const names = duplicateRunNames(project.runs)
  const run = project.runs.find((r) => r.id === comment.runId)
  return (
    <>
      <div className="row sub-run">
        <label htmlFor="sub-run">关联实验</label>
        {!!(project.runs.length || comment.runId) && (
          <select
            className="field fill"
            id="sub-run"
            value={comment.runId ?? ''}
            onChange={(e) => change({ runId: e.target.value || undefined })}
          >
            <option value="">无</option>
            {comment.runId && (!run || !hasResult(run)) && (
              <option value={comment.runId} disabled>
                原实验已移除或未完成
              </option>
            )}
            {project.runs.filter(hasResult).map((r) => (
              <option key={r.id} value={r.id}>
                {names.get(r.id) ?? r.name}
              </option>
            ))}
          </select>
        )}
        {!comment.resolved && (
          <button className="btn" onClick={supplement}>
            {project.runs.length ? '补充实验' : '记录实验'}
          </button>
        )}
        {run && (
          <button className="btn" onClick={() => show(true)}>
            查看记录
          </button>
        )}
      </div>
      {run && (
        <div className="sub-results">
          <p>
            {hasResult(run)
              ? run.result
              : run.status === '失败'
                ? '实验失败，暂无可引用结果'
                : run.status === '计划中'
                  ? '计划中，尚未运行'
                  : '尚未记录结果'}
          </p>
          {hasResult(run) && (
            <ConditionAccess
              project={project}
              entry={entry}
              run={run}
              comment={comment}
              edit={edit}
              activate={activate}
            />
          )}
          {hasResult(run) && (
            <button
              className="btn"
              disabled={appendResult(comment.reply, run) === comment.reply}
              onClick={() => change({ reply: appendResult(comment.reply, run) })}
            >
              引用到回复
            </button>
          )}
        </div>
      )}
      {view && run && (
        <ReviewRunDetails
          project={project}
          run={run}
          openSource={(s) => {
            show(false)
            openSource(s)
          }}
          close={() => show(false)}
        />
      )}
    </>
  )
}
