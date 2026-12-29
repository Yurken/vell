import { ResponseDialog } from './ResponseDialog'
import { useResponseLetter } from './useResponseLetter'
import { canResolve } from './reviewState'
import { lazy, Suspense } from 'react'
import { ReviewRun } from './ReviewRun'
import { ReviewHistoryAccess } from './ReviewHistoryAccess'
import type { ReviewState } from './shared'
import { useReviewComment } from './useReviewComment'
import { Check, Pencil, Plus, RotateCcw } from 'lucide-react'
import {
  type EditProject,
  type Prepare,
  type Project,
  type Source,
  type Submission,
} from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { ReviewPassage } from './ReviewPassage'
import { eligibleReply } from './replyTarget'
import { replyRequest } from './revisions'
import { CommentDialog } from './CommentDialog'

const ReviewEvidenceDialog = lazy(() =>
  import('./ReviewEvidenceDialog').then((m) => ({ default: m.ReviewEvidenceDialog })),
)
const ReplyPreview = lazy(() => import('./ReplyPreview').then((m) => ({ default: m.ReplyPreview })))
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
  const {
    dialog,
    setDialog,
    close,
    review,
    rows,
    current,
    comment,
    pending,
    choose,
    change,
    saveComment,
    supplement,
  } = useReviewComment(project, sub, edit, experiments)
  const letter = useResponseLetter(sub, review, edit)
  const returning = !!comment && letter.back?.target === comment.id
  return (
    <section className="sub-reviews">
      <div className="row wrap">
        <h2 className="fill">审稿意见</h2>
        <ReviewHistoryAccess
          project={project}
          submission={sub}
          edit={edit}
          originalId={comment?.historicalCommentId}
          locked={locked}
        />
        {!!sub.comments.length && !returning && (
          <button className="ghost" onClick={letter.start}>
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
              <button
                className="ghost"
                onClick={() => {
                  choose({ commentId: comment.id })
                  setDialog('evidence')
                }}
              >
                核对材料
              </button>
            )}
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
          {!locked && (
            <ReviewRun
              key={comment.id}
              edit={edit}
              entry={sub}
              activate={() => choose({ commentId: comment.id })}
              project={project}
              comment={comment}
              change={change}
              supplement={supplement}
              openSource={openSource}
            />
          )}
          <label>
            回复草稿
            <textarea
              key={comment.id}
              className="field"
              data-reply-entry={sub.id}
              data-reply-comment={comment.id}
              rows={6}
              readOnly={locked}
              value={comment.reply}
              placeholder="记录修改内容和依据"
              onChange={(e) => change({ reply: e.target.value })}
            />
          </label>
          {returning && (
            <button className="btn" onClick={letter.start}>
              返回回复信
            </button>
          )}
          {!locked && (
            <div className="actions">
              <button className="ghost" onClick={() => prepare(replyRequest(project, sub, comment))}>
                起草回复
              </button>
              {project.messages.some((m) => eligibleReply(m, sub, comment)) && (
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
      {letter.open && (
        <ResponseDialog
          project={project}
          entry={sub}
          initial={letter.back?.options}
          inspect={letter.inspect}
          onClose={letter.close}
        />
      )}
      {dialog === 'switch' && comment && !locked && project.supplement && (
        <Dialog title="切换补充实验" onClose={close}>
          <p>将结束以下意见的补充实验，已有记录和回复保持不变。</p>
          <blockquote className="quote">{project.supplement.initial.text}</blockquote>
          <div className="actions">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" onClick={supplement}>
              切换到意见 {current.number}
            </button>
          </div>
        </Dialog>
      )}
      {(dialog === 'new' || dialog === 'edit') && (
        <CommentDialog text={dialog === 'edit' ? comment?.text : ''} onSave={saveComment} onClose={close} />
      )}
      {dialog === 'reply' && comment && !locked && (
        <Suspense fallback={null}>
          <ReplyPreview
            key={comment.id}
            project={project}
            entry={sub}
            comment={comment}
            edit={edit}
            close={close}
          />
        </Suspense>
      )}
      {dialog === 'evidence' && comment && !locked && (
        <Suspense fallback={null}>
          <ReviewEvidenceDialog
            key={comment.id}
            project={project}
            entry={sub}
            comment={comment}
            edit={edit}
            pick={pick}
            openSource={openSource}
            prepare={prepare}
            supplement={supplement}
            close={close}
          />
        </Suspense>
      )}
    </section>
  )
}
