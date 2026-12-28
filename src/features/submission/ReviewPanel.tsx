import { useState } from 'react'
import { Check, Pencil, Plus, RotateCcw } from 'lucide-react'
import { uid, type EditProject, type Project, type Source, type Submission } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { RunDetails } from '../experiments/RunDialogs'
import { appendResult, reviewRows, updateComment, type Comment, type ReviewState } from './shared'
import { CommentDialog } from './SubmissionDialogs'

type Props = {
  submission: Submission
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  experiments: () => void
}

export function ReviewPanel({ submission: sub, project, edit, openSource, experiments }: Props) {
  const [dialog, setDialog] = useState<'new' | 'edit' | 'run'>()
  const review: ReviewState =
    project.review?.submissionId === sub.id ? project.review : { submissionId: sub.id }
  const rows = reviewRows(sub, review)
  const current = rows.find((r) => r.comment.id === review.commentId) ?? rows[0]
  const comment = current?.comment
  const run = project.runs.find((r) => r.id === comment?.runId)
  const pending = sub.comments.filter((c) => !c.resolved).length
  const close = () => setDialog(undefined)

  function choose(fields: Partial<ReviewState>) {
    edit((p) => {
      p.review = { ...review, ...fields }
    })
  }
  function change(fields: Partial<Omit<Comment, 'id'>>) {
    edit((p) => {
      const c = p.submissions.find((s) => s.id === sub.id)?.comments.find((r) => r.id === comment.id)
      if (!c) return
      updateComment(c, fields)
      p.review = { ...review, commentId: c.id }
      if (review.filter === 'resolved' && !c.resolved) p.review.filter = 'all'
      if (fields.text !== undefined) p.review.query = ''
    })
  }
  function saveComment(text: string) {
    if (dialog === 'new') {
      const id = uid()
      edit((p) => {
        p.submissions.find((s) => s.id === sub.id)?.comments.push({ id, text, reply: '', resolved: false })
        p.review = { submissionId: sub.id, commentId: id }
      })
    } else change({ text })
    close()
  }

  return (
    <section className="sub-reviews">
      <div className="row">
        <h2 className="fill">审稿意见</h2>
        <button className="btn" onClick={() => setDialog('new')}>
          <Plus />
          添加意见
        </button>
      </div>
      {sub.comments.length > 0 && (
        <div className="row sub-filters">
          <input
            className="field fill"
            type="search"
            placeholder="搜索审稿意见"
            aria-label="搜索审稿意见"
            value={review.query || ''}
            onChange={(e) => choose({ query: e.target.value })}
          />
          <select
            className="field"
            aria-label="筛选意见"
            value={review.filter || 'all'}
            onChange={(e) => choose({ filter: e.target.value as ReviewState['filter'] })}
          >
            <option value="all">全部 {sub.comments.length}</option>
            <option value="pending">待回复 {pending}</option>
            <option value="resolved">已处理 {sub.comments.length - pending}</option>
          </select>
        </div>
      )}
      {comment ? (
        <div className="stack">
          {rows.length > 1 && (
            <select
              className="field"
              aria-label="选择意见"
              value={comment.id}
              onChange={(e) => choose({ commentId: e.target.value })}
            >
              {rows.map((r) => (
                <option key={r.comment.id} value={r.comment.id}>
                  意见 {r.number} · {r.comment.text.slice(0, 72)}
                </option>
              ))}
            </select>
          )}
          <div className="row">
            <span className="fill">意见 {current.number}</span>
            <span className={comment.resolved ? 'sub-done' : 'muted'}>
              {comment.resolved ? '已处理' : '待回复'}
            </span>
            <IconButton label="编辑意见" onClick={() => setDialog('edit')}>
              <Pencil />
            </IconButton>
          </div>
          <blockquote className="sub-text">{comment.text}</blockquote>
          <div className="row sub-run">
            <label htmlFor="sub-run">关联实验</label>
            {project.runs.length ? (
              <select
                className="field fill"
                id="sub-run"
                value={comment.runId ?? ''}
                onChange={(e) => change({ runId: e.target.value || undefined })}
              >
                <option value="">无</option>
                {project.runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            ) : (
              <button
                className="btn"
                onClick={() => {
                  choose({ commentId: comment.id })
                  experiments()
                }}
              >
                记录实验
              </button>
            )}
            {run && (
              <button className="btn" onClick={() => setDialog('run')}>
                查看记录
              </button>
            )}
          </div>
          {run && (
            <div className="sub-results">
              <p>{run.result || '尚未记录结果'}</p>
              {run.result && (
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
          <label>
            回复草稿
            <textarea
              key={comment.id}
              className="field"
              rows={6}
              value={comment.reply}
              placeholder="记录修改内容和依据"
              onChange={(e) => change({ reply: e.target.value })}
            />
          </label>
          <div className="actions">
            <button
              className={'btn' + (comment.resolved ? '' : ' primary')}
              disabled={!comment.resolved && !comment.reply.trim()}
              onClick={() => change({ resolved: !comment.resolved })}
            >
              {comment.resolved ? (
                <>
                  <RotateCcw />
                  重新打开
                </>
              ) : (
                <>
                  <Check />
                  标记已处理
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <div className="empty">{sub.comments.length ? '没有符合条件的意见。' : '暂无审稿意见。'}</div>
      )}
      {(dialog === 'new' || dialog === 'edit') && (
        <CommentDialog text={dialog === 'edit' ? comment?.text : ''} onSave={saveComment} onClose={close} />
      )}
      {dialog === 'run' && run && (
        <Dialog title="运行记录" onClose={close}>
          <RunDetails project={project} run={run} openSource={openSource} />
        </Dialog>
      )}
    </section>
  )
}
