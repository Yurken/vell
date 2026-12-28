import { ResponseDialog } from './ResponseDialog'
import { canResolve } from './reviewState'
import { hasResult } from '../experiments/comparisonData'
import { useState } from 'react'
import { Check, Pencil, Plus, RotateCcw } from 'lucide-react'
import {
  uid,
  type EditProject,
  type Prepare,
  type Project,
  type Source,
  type Submission,
} from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { RunDetails } from '../experiments/RunDialogs'
import { appendResult, reviewRows, updateComment, type Comment, type ReviewState } from './shared'
import type { Hit } from '../workspace/shared'
import { ReviewPassage, ReplyPreview } from './ReviewPassage'
import { archived, replyRequest } from './revisions'
import { CommentDialog } from './SubmissionDialogs'

type Props = {
  submission: Submission
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  prepare: Prepare
  locked: boolean
  pick: (hit: Hit) => void
  experiments: () => void
}

export function ReviewPanel({
  submission: sub,
  project,
  edit,
  openSource,
  experiments,
  prepare,
  pick,
  locked,
}: Props) {
  const [dialog, setDialog] = useState<'new' | 'edit' | 'run' | 'reply' | 'letter'>()
  const review: ReviewState =
    project.review?.submissionId === sub.id ? project.review : { submissionId: sub.id }
  const rows = reviewRows(sub, review)
  const current = rows.find((r) => r.comment.id === review.commentId) ?? rows[0]
  const comment = current?.comment
  const run = locked ? undefined : project.runs.find((r) => r.id === comment?.runId)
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
      if (!c || archived(p, sub.id)) return
      if (fields.resolved && !canResolve(p, sub, c)) return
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
        if (archived(p, sub.id)) return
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
        {!!sub.comments.length && (
          <button className="ghost" onClick={() => setDialog('letter')}>
            整理回复
          </button>
        )}
        {!locked && (
          <button className="btn" onClick={() => setDialog('new')}>
            <Plus />
            添加意见
          </button>
        )}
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
            {!locked && (
              <IconButton label="编辑意见" onClick={() => setDialog('edit')}>
                <Pencil />
              </IconButton>
            )}
          </div>
          <blockquote className="sub-text">{comment.text}</blockquote>
          {!locked && comment.recheck && (
            <details className="sub-compare">
              <summary>{comment.recheck}，请重新核对回复</summary>
              {comment.reviewed?.paragraph && <p className="quote">原段落 · {comment.reviewed.paragraph}</p>}
              {comment.reviewed?.run && (
                <p className="quote">
                  原实验 · {comment.reviewed.run.name} · {comment.reviewed.run.result}
                </p>
              )}
            </details>
          )}
          {locked && comment.reviewed?.run && (
            <p className="quote">
              实验 · {comment.reviewed.run.name} · {comment.reviewed.run.result}
            </p>
          )}
          <ReviewPassage
            openSource={openSource}
            project={project}
            entry={sub}
            comment={comment}
            locked={locked}
            onChange={(blockId) => change({ blockId })}
            pick={pick}
          />
          {(!locked || run) && (
            <div className="row sub-run">
              <label htmlFor="sub-run">关联实验</label>
              {project.runs.length || comment.runId ? (
                <select
                  className="field fill"
                  id="sub-run"
                  disabled={locked}
                  value={comment.runId ?? ''}
                  onChange={(e) => change({ runId: e.target.value || undefined })}
                >
                  <option value="">无</option>
                  {comment.runId && (!run || (run.status && run.status !== '已记录')) && (
                    <option value={comment.runId} disabled>
                      原实验已移除或未完成
                    </option>
                  )}
                  {project.runs
                    .filter((r) => !r.status || r.status === '已记录')
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              ) : null}
              {!locked && !comment.resolved && !run && (
                <button
                  className="btn"
                  onClick={() => {
                    choose({ commentId: comment.id })
                    experiments()
                  }}
                >
                  {project.runs.length ? '补充实验' : '记录实验'}
                </button>
              )}
              {run && (
                <button className="btn" onClick={() => setDialog('run')}>
                  查看记录
                </button>
              )}
            </div>
          )}
          {run && (
            <div className="sub-results">
              <p>{run.result || '尚未记录结果'}</p>
              {!locked && hasResult(run) && (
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
              readOnly={locked}
              value={comment.reply}
              placeholder="记录修改内容和依据"
              onChange={(e) => change({ reply: e.target.value })}
            />
          </label>
          {!locked && (
            <div className="actions">
              <button className="ghost" onClick={() => prepare(replyRequest(project, sub, comment))}>
                起草回复
              </button>
              {project.messages.some((m) => !m.busy && !m.error && m.answer.trim()) && (
                <button className="ghost" onClick={() => setDialog('reply')}>
                  选用对话回复
                </button>
              )}
              <div className="fill" />
              <button
                className={'btn' + (comment.resolved ? '' : ' primary')}
                disabled={!comment.resolved && !canResolve(project, sub, comment)}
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
          )}
        </div>
      ) : (
        <div className="empty">{sub.comments.length ? '没有符合条件的意见。' : '暂无审稿意见。'}</div>
      )}
      {dialog === 'letter' && <ResponseDialog project={project} entry={sub} onClose={close} />}
      {(dialog === 'new' || dialog === 'edit') && (
        <CommentDialog text={dialog === 'edit' ? comment?.text : ''} onSave={saveComment} onClose={close} />
      )}
      {dialog === 'reply' && comment && !locked && (
        <ReplyPreview
          project={project}
          close={close}
          apply={(answer) =>
            change({
              reply: [comment.reply.trimEnd(), answer].filter(Boolean).join('\n\n'),
            })
          }
        />
      )}
      {dialog === 'run' && run && (
        <Dialog title="运行记录" onClose={close}>
          <RunDetails project={project} run={run} openSource={openSource} />
        </Dialog>
      )}
    </section>
  )
}
