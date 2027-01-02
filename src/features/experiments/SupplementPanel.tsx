import { useState } from 'react'
import type { Project } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { ConditionPicker } from '../submission/ConditionPicker'
import { supplementResults } from '../submission/supplement'
import { SupplementTrack } from './SupplementTrack'
import { duplicateRunNames } from './runNames'
import type { useSupplement } from './useSupplement'

type Flow = ReturnType<typeof useSupplement>
type Evidence = NonNullable<Project['supplement']>['initial']

function Opinion({ value, names }: { value: Evidence; names?: Map<string, string> }) {
  const name = value.runId && (names?.get(value.runId) ?? value.name ?? '记录已移除')
  return (
    <dl className="exp-summary">
      <dt>审稿意见</dt>
      <dd>{value.text}</dd>
      <dt>回复草稿</dt>
      <dd>{value.reply || '未填写'}</dd>
      {value.blockId && (
        <>
          <dt>关联段落</dt>
          <dd>{value.paragraph === undefined ? '原段落已删除' : value.paragraph || '空白段落'}</dd>
        </>
      )}
      <dt>关联实验</dt>
      <dd>{name ? name + (value.result ? '\n' + value.result : '') : '无'}</dd>
    </dl>
  )
}

function Options({ flow }: { flow: Flow }) {
  const { preview, change } = flow
  if (!preview?.rows.length) return null
  const { rows, selected } = preview
  const picker = <ConditionPicker rows={rows} selected={selected} change={change} />
  if (rows.some((row) => row.requested)) return picker
  return (
    <details>
      <summary>附加实验条件{selected.length ? ' · ' + selected.length : ''}</summary>
      {picker}
    </details>
  )
}

function Preview({ flow, names }: { flow: Flow; names: Map<string, string> }) {
  const [approved, approve] = useState(false)
  const [labels] = useState(names)
  const { preview, status, error, close, back } = flow
  if (!preview || !status) return null
  const duplicate = preview.reply === preview.current.reply
  return (
    <TaskPanel title="预览审稿回复" onClose={close}>
      <strong>
        {preview.current.venue} · 第 {preview.round} 轮 · 意见 {preview.number}
      </strong>
      {preview.changed && (
        <details>
          <summary>查看发起时的意见和回复</summary>
          <Opinion value={status.task.initial} />
        </details>
      )}
      <Opinion value={preview.current} names={labels} />
      {preview.current.runId !== preview.runId && (
        <dl className="exp-summary">
          <dt>{preview.replacing ? '更换为' : '将关联'}</dt>
          <dd>{labels.get(preview.runId) ?? preview.name}</dd>
        </dl>
      )}
      <Options flow={flow} />
      <dl className="exp-summary">
        <dt>{duplicate ? '已有结果' : '追加内容'}</dt>
        <dd>
          {duplicate
            ? '「' + preview.name + '」\n' + preview.result
            : preview.reply.slice(preview.current.reply.length).trimStart()}
        </dd>
      </dl>
      {duplicate && <span className="hint">回复中已有这条结果，仅更新关联。</span>}
      {preview.changed && (
        <label className="row">
          <input type="checkbox" checked={approved} onChange={(event) => approve(event.target.checked)} />
          内容有变更，已核对最新意见、回复和关联材料
        </label>
      )}
      {error && (
        <span role="alert" className="red">
          意见或实验已变更，请重新预览。
        </span>
      )}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={error || (preview.changed && !approved)}
          onClick={() => back(approved)}
        >
          {duplicate ? '确认关联' : preview.replacing ? '更换关联并追加' : '确认追加'}
        </button>
      </div>
    </TaskPanel>
  )
}

type Props = { project: Project; flow: Flow; openRelated: (runId: string) => void }

export function SupplementPanel({ project, flow, openRelated }: Props) {
  if (!flow.status) return null
  const { task, target, current, changed, blocked } = flow.status
  const runs = supplementResults(project)
  const selected = runs.find((run) => run.id === task.candidateId)
  const names = duplicateRunNames(project.runs)
  return (
    <section className="stack exp-review" aria-label="补充实验">
      <div className="row wrap">
        <h2 className="fill cut">
          {current?.venue ?? task.initial.venue} · 第 {task.round} 轮{' '}
          {target ? '· 意见 ' + target.number : ''}
        </h2>
        {target && (
          <button className="ghost" onClick={() => flow.back()}>
            返回意见
          </button>
        )}
        <button className="ghost" onClick={flow.end}>
          结束补充
        </button>
      </div>
      <Opinion value={current ?? task.initial} names={current && !target?.locked ? names : undefined} />
      {changed && (
        <details>
          <summary>内容有变更，查看发起时的记录</summary>
          <Opinion value={task.initial} />
        </details>
      )}
      {blocked ? (
        <span role="status" className="muted">
          {blocked}
        </span>
      ) : (
        <SupplementTrack
          project={project}
          flow={flow}
          names={names}
          results={runs}
          openRelated={openRelated}
        />
      )}
      {!blocked && (!task.planRunId || runs.length > 0) && (
        <div className="row wrap">
          <select
            aria-label="补充实验结果"
            className="field fill"
            value={selected?.id ?? ''}
            onChange={(event) => flow.choose(event.target.value)}
          >
            <option value="">
              {task.candidateId && !selected ? '原结果不可用，请重新选择' : '选择实验结果'}
            </option>
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {names.get(run.id) ?? run.name}
              </option>
            ))}
          </select>
          <button className="btn" disabled={!selected} onClick={() => selected && flow.open(selected.id)}>
            预览回复
          </button>
        </div>
      )}
      {flow.error && !flow.preview && (
        <span role="alert" className="red">
          意见或实验已变更，请重新选择。
        </span>
      )}
      {flow.preview && <Preview flow={flow} names={names} />}
    </section>
  )
}
