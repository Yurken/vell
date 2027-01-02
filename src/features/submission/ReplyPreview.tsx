import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import type { EditProject, Message, Project, Submission } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { replyContext } from './replyOrigin'
import {
  appendReply,
  duplicateReply,
  eligibleReply,
  locateReply,
  replyHit,
  replyPreview,
} from './replyTarget'
import { useReplyJump, useReplyPreview } from './useReplyPreview'
import type { Comment } from './shared'

type Props = {
  project: Project
  entry: Submission
  comment: Comment
  edit: EditProject
  close: () => void
  message?: Message
  after?: () => void
}

export function ReplyPreview(props: Props) {
  const { project, entry, comment, message, close } = props
  const eligible = message
    ? [message]
    : project.messages
        .filter((m) => eligibleReply(m, entry, comment))
        .reverse()
        .sort((a, b) => Number(!!b.replyTarget) - Number(!!a.replyTarget))
  const [id, setId] = useState(eligible[0]?.id)
  const selected = eligible.find((m) => m.id === id)
  return (
    <TaskPanel title={message ? '核对审稿回复' : '选用对话回复'} onClose={close}>
      <strong>
        {entry.venue} · 第 {entry.round ?? 1} 轮 · 意见{' '}
        {entry.comments.findIndex((c) => c.id === comment.id) + 1}
      </strong>
      <blockquote className="quote">{comment.text}</blockquote>
      {!message && (
        <select
          className="field"
          aria-label="选择对话回复"
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          {eligible.map((m) => (
            <option key={m.id} value={m.id}>
              {m.replyTarget ? '本条意见 · ' + m.answer.slice(0, 72) : m.question.slice(0, 72)}
            </option>
          ))}
        </select>
      )}
      {selected ? (
        <Draft key={selected.id} {...props} message={selected} />
      ) : (
        <div role="alert">回复已移除，请重新选择。</div>
      )}
    </TaskPanel>
  )
}

function Draft({ project, entry, comment, edit, close, message, after }: Props & { message: Message }) {
  const [text, change] = useState(message.answer)
  const [failed, fail] = useState(false)
  const context = replyContext(project, entry, comment)
  const preview = replyPreview(project, entry, comment, message)
  const { checking, changed, approved, approve } = useReplyPreview(preview.state, preview.baseline)
  const repeated = duplicateReply(comment.reply, text)
  const disabled = checking || (changed && !approved) || repeated || !text.trim()
  function apply() {
    if (disabled) return
    let ok = false
    edit((p) => {
      ok = appendReply(p, preview, text, !after)
    })
    if (!ok) return fail(true)
    close()
    after?.()
  }
  return (
    <>
      {comment.reply && (
        <div>
          <strong>已有回复</strong>
          <p className="quote">{comment.reply}</p>
        </div>
      )}
      {changed && (
        <div role="alert" className="stack">
          <span>意见、回复或关联材料已变化，请重新核对。</span>
          {comment.blockId && <p className="quote">当前段落 · {context.live?.text || '未找到正文'}</p>}
          {comment.runId && (
            <p className="quote">
              关联实验 ·{' '}
              {context.result ? context.result.name + ' · ' + context.result.result : '暂无可用结果'}
            </p>
          )}
          <label className="row">
            <input type="checkbox" checked={approved} onChange={(e) => approve(e.target.checked)} />
            已核对当前意见和材料
          </label>
        </div>
      )}
      <label>
        拟追加内容
        <textarea rows={6} className="field" value={text} onChange={(e) => change(e.target.value)} />
      </label>
      {repeated && <span className="muted">此段已在回复中</span>}
      {comment.resolved && <span>追加后，此条意见将重新标为待回复。</span>}
      {failed && <div role="alert">意见或回答已变更，请重新打开核对。</div>}
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button className="btn primary" disabled={disabled} onClick={apply}>
          追加到回复
        </button>
      </div>
    </>
  )
}

export function ReplyAction({
  project,
  message,
  edit,
  pick,
}: {
  project: Project
  message: Message
  edit: EditProject
  pick: (hit: Hit) => void
}) {
  const [open, show] = useState(false)
  const jumpTo = useReplyJump(project, pick)
  const target = message.replyTarget
  if (!target) return null
  const point = locateReply(project, target)
  if (!point) return <span className="muted">原投稿或意见已变更</span>
  const { entry, comment, number, locked } = point
  function jump() {
    jumpTo(replyHit(project, entry, comment))
  }
  return (
    <>
      <div className="row wrap">
        {!locked && !target.applied && (
          <button className="btn" onClick={() => show(true)}>
            用于审稿回复
          </button>
        )}
        <button className="link cut" title={entry.venue} onClick={jump}>
          {locked ? '已归档 · ' : target.applied ? '已追加 · ' : ''}第 {target.round} 轮 · 意见 {number}
        </button>
      </div>
      {open && !locked && !target.applied && (
        <ReplyPreview
          project={project}
          edit={edit}
          entry={entry}
          comment={comment}
          message={message}
          close={() => show(false)}
          after={jump}
        />
      )}
    </>
  )
}
