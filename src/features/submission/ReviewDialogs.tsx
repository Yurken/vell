import { lazy, Suspense } from 'react'
import { TaskPanel } from '../../shared/ui'
import { CommentDialog } from './CommentDialog'
import type { ReviewPanelProps } from './ReviewPanel'
import type { useReviewComment } from './useReviewComment'

const ReviewEvidenceDialog = lazy(() =>
  import('./ReviewEvidenceDialog').then((m) => ({ default: m.ReviewEvidenceDialog })),
)
const ReplyPreview = lazy(() => import('./ReplyPreview').then((m) => ({ default: m.ReplyPreview })))

type Props = { panel: ReviewPanelProps; state: ReturnType<typeof useReviewComment> }
export function ReviewDialogs({ panel, state }: Props) {
  const { submission: sub, project, edit, prepare, experiments, openSource, pick, locked } = panel
  const { dialog, close, comment, current, saveComment, supplement, switchTask, switchStale } = state
  return (
    <>
      {dialog === 'switch' && comment && !locked && switchTask && (
        <TaskPanel title="切换补充实验" onClose={close}>
          <p>将结束以下意见的补充实验，已有记录和回复保持不变。</p>
          <blockquote className="quote">{switchTask.initial.text}</blockquote>
          {switchStale && (
            <span role="alert" className="red">
              补充实验或意见已变化，请重新选择。
            </span>
          )}
          <div className="actions">
            <button className="btn" onClick={close}>
              取消
            </button>
            <button className="btn primary" disabled={switchStale} onClick={supplement}>
              切换到意见 {current.number}
            </button>
          </div>
        </TaskPanel>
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
            experiments={experiments}
            close={close}
          />
        </Suspense>
      )}
    </>
  )
}
