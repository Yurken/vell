import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { references } from '../writing/shared'
import { passageSources } from './citations'
import { PassageSources } from './PassageSources'
import type { Project, Submission, Source } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { Comment } from './shared'
import { reviewCopy } from './revisions'

type Props = {
  project: Project
  entry: Submission
  comment: Comment
  locked: boolean
  onChange: (blockId?: string) => void
  pick: (hit: Hit) => void
  openSource: (source: Source) => void
}

export function ReviewPassage({ project, entry, comment, locked, onChange, pick, openSource }: Props) {
  const draft = project.drafts.find((d) => d.id === entry.draftId)
  const live = draft?.blocks.find((b) => b.id === comment.blockId)
  const copy = reviewCopy(project, entry)
  const original = copy?.blocks.find((b) => b.id === comment.blockId)
  const frozen = original && (
    <PassageSources
      block={original}
      project={project}
      sources={passageSources(original, new Map(copy?.papers?.map((p) => [p.id, p])))}
      openSource={openSource}
    />
  )
  const blocks = draft?.blocks ?? []
  if (locked)
    return (
      <>
        {original && <blockquote className="quote">{original.text}</blockquote>}
        {frozen}
        {comment.reviewed?.paragraph && comment.reviewed.paragraph !== original?.text && (
          <details>
            <summary>归档时的段落</summary>
            <p className="quote">{comment.reviewed.paragraph}</p>
          </details>
        )}
      </>
    )

  function locate() {
    if (!draft || !live) return
    pick({
      tab: 'write',
      category: '文稿',
      title: draft.title,
      draftId: draft.id,
      passage: { blockId: live.id, offset: 0, length: live.text.length },
    })
  }
  return (
    <>
      <div className="row sub-run">
        <label htmlFor="review-passage">关联段落</label>
        <select
          className="field fill"
          id="review-passage"
          value={comment.blockId ?? ''}
          onChange={(e) => onChange(e.target.value || undefined)}
        >
          <option value="">无</option>
          {comment.blockId && !live && (
            <option disabled value={comment.blockId}>
              原段落已删除
            </option>
          )}
          {blocks.map((b, i) => (
            <option value={b.id} key={b.id}>
              第 {i + 1} 段 · {b.text.slice(0, 60) || '空白段落'}
            </option>
          ))}
        </select>
        {live && (
          <button className="btn" onClick={locate}>
            定位段落
          </button>
        )}
      </div>
      {comment.blockId && (
        <details key={comment.blockId} className="sub-compare">
          <summary>{original ? '对照送审稿' : '查看关联段落'}</summary>
          {original && (
            <>
              <h3>送审原文</h3>
              <p className="quote">{original.text}</p>
              {frozen}
            </>
          )}
          <h3>当前文稿</h3>
          <p className="quote">{live ? live.text || '空白段落' : '关联段落已删除，请重新选择。'}</p>
          {draft && live && (
            <PassageSources
              block={live}
              project={project}
              sources={passageSources(
                live,
                new Map(references(project, { ...draft, blocks: [live] }).map((p) => [p.id, p])),
              )}
              openSource={openSource}
            />
          )}
        </details>
      )}
    </>
  )
}

export function ReplyPreview({
  project,
  apply,
  close,
}: {
  project: Project
  apply: (text: string) => void
  close: () => void
}) {
  const eligible = project.messages.filter((m) => !m.busy && !m.error && m.answer.trim()).reverse()
  const [id, setId] = useState(eligible[0]?.id)
  const message = eligible.find((m) => m.id === id)
  return (
    <Dialog title="选用对话回复" onClose={close}>
      <select className="field" aria-label="选择对话回复" value={id} onChange={(e) => setId(e.target.value)}>
        {eligible.map((m) => (
          <option key={m.id} value={m.id}>
            {m.question.slice(0, 72)}
          </option>
        ))}
      </select>
      <p className="quote">{message?.answer}</p>
      <div className="actions">
        <button className="btn" onClick={close}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!message}
          onClick={() => {
            if (message) apply(message.answer)
            close()
          }}
        >
          追加到回复
        </button>
      </div>
    </Dialog>
  )
}
