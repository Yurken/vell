import type { EditProject } from '../../shared/model'
import { TaskPanel } from '../../shared/ui'
import { ConditionPicker } from './ConditionPicker'
import type { ConditionSelection } from './conditionReply'
import { useConditionReply } from './useConditionReply'
import type { Comment } from './shared'

type Props = {
  selection: ConditionSelection
  comment: Comment
  edit: EditProject
  cancel: () => void
  done: () => void
}

export function ConditionDialog({ selection, comment, edit, cancel, done }: Props) {
  const { initial, selected, choose, error, preview, added, save } = useConditionReply(
    selection,
    comment,
    edit,
    done,
  )
  const { run, paragraph } = selection
  const changes = [
    !run.linked && (initial.runId ? '更换关联实验' : '关联该实验'),
    paragraph && !paragraph.linked && (initial.blockId ? '更换关联段落为' : '关联') + paragraph.title,
    initial.resolved && '意见改为待回复',
  ].filter(Boolean)
  return (
    <TaskPanel title="引用实验条件" onClose={cancel}>
      <div className="sub-condition-body scroller">
        <blockquote className="sub-text sub-condition-question">{initial.text}</blockquote>
        <span className="sub-condition-source">{run.displayTitle ?? run.title}</span>
        <ConditionPicker rows={run.conditions ?? []} selected={selected} change={choose} />
        {selected.length > 0 &&
          (added ? (
            <section ref={preview} className="sub-condition-reply scroller" aria-label="回复预览">
              {initial.reply}
              <strong>{added}</strong>
            </section>
          ) : (
            <span className="muted" role="status">
              没有可追加的新条件
            </span>
          ))}
      </div>
      {error ? (
        <span role="alert" className="red">
          意见或材料已变化，请重新核对。
        </span>
      ) : (
        !!changes.length && <span className="muted">{changes.join('，')}</span>
      )}
      <div className="actions">
        <button className="btn" onClick={cancel}>
          取消
        </button>
        <button className="btn primary" disabled={error || !added} onClick={save}>
          追加到回复
        </button>
      </div>
    </TaskPanel>
  )
}
