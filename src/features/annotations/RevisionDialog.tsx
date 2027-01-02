import { useMemo, useState } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import type { EditProject } from '../../shared/model'
import { readingChange } from './readingChange'
import { useRevision } from './useRevision'
import type { Revision } from './revision'
import './annotationReview.css'

export default function RevisionDialog({
  review,
  edit,
  close,
}: {
  review: Revision
  edit: EditProject
  close: () => void
}) {
  const [text, change] = useState(review.original)
  const { error, save } = useRevision(edit, review, close)
  const note = !!review.destination.noteId
  const unchanged = text === review.original
  const number = useMemo(() => readingChange(review.adopted, review.latest, review.original), [review])
  return (
    <TaskPanel title="核对标注" onClose={close} draft={text} baseline={review.original}>
      <div className="scroller annotation-compare">
        <section>
          <div className="row">
            <strong className="fill">第 {review.page} 页 · 当前标注</strong>
            <button className="ghost" onClick={() => change(review.latest)} disabled={review.latest === text}>
              采用标注文字
            </button>
          </div>
          <blockquote className="quote">{review.latest}</blockquote>
          <details>
            <summary>上次核对的文字</summary>
            <blockquote className="quote">{review.adopted || '仅保留框选位置'}</blockquote>
          </details>
        </section>
        <section>
          <div className="row">
            <strong className="fill">{note ? '笔记' : '段落'}</strong>
            {number && unchanged && (
              <button className="link" onClick={() => change(number.preview)}>
                仅替换 {number.from} → {number.to}
              </button>
            )}
            <button className="ghost" disabled={unchanged} onClick={() => change(review.original)}>
              还原
            </button>
          </div>
          <textarea
            data-focus
            aria-label="修订内容"
            value={text}
            rows={6}
            className="field"
            onChange={(e) => change(e.target.value)}
          />
        </section>
      </div>
      {error && <span role="alert">{error}</span>}
      <div className="actions">
        <CancelEdit />
        <button
          className="btn primary"
          disabled={!!error || (!unchanged && !text.trim())}
          onClick={() => save(text)}
        >
          {unchanged ? '保留现文并确认' : note ? '更新笔记' : '更新段落'}
        </button>
      </div>
    </TaskPanel>
  )
}
