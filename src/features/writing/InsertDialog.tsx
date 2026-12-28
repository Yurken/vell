import { useState } from 'react'
import { currentDraft, type Project } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import type { Insert } from './shared'

type Props = {
  project: Project
  insert: Insert
  apply: (item: Insert, after: string) => void
  onClose: () => void
}
export function InsertDialog({ project, insert, apply, onClose }: Props) {
  const [figure, setFigure] = useState(!!insert.source?.rect)
  const [text, setText] = useState(insert.text)
  const [draftId, setDraft] = useState(insert.draftId || project.draftId)
  const draft = project.drafts.find((d) => d.id === draftId) ?? currentDraft(project)
  const [after, setAfter] = useState(insert.target || draft.cursor?.blockId || draft.blocks.at(-1)!.id)
  const target = draft.blocks.find((b) => b.id === after)
  const stale =
    insert.baseline !== undefined &&
    (draft.id !== insert.draftId || !target || insert.baseline !== target.text || insert.target !== after)
  const [reviewedText, setReviewedText] = useState<string>()
  const reviewed = !!target && reviewedText === target.text
  const paper = project.papers.find((f) => f.id === insert.source?.paperId)
  return (
    <Dialog title="用于文稿" onClose={onClose}>
      {insert.source && (
        <div className="quote">
          <div>{insert.source.quote || (insert.source.rect ? '原文框选' : '')}</div>
          <span className="muted">
            {paper?.title} · 第 {insert.source.page} 页
          </span>
        </div>
      )}
      {insert.source?.rect && (
        <label className="row">
          <input type="checkbox" checked={figure} onChange={(e) => setFigure(e.target.checked)} />
          附上框选图片
        </label>
      )}
      {insert.run && <p>实验 · {insert.run.name}</p>}
      <label>
        目标文稿
        <select
          className="field"
          value={draft.id}
          onChange={(e) => {
            const next = project.drafts.find((d) => d.id === e.target.value)!
            setDraft(next.id)
            setAfter(next.blocks.at(-1)!.id)
            setReviewedText(undefined)
          }}
        >
          {project.drafts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title}
            </option>
          ))}
        </select>
      </label>
      <label>
        插入位置
        <select
          className="field"
          value={target ? after : ''}
          onChange={(e) => {
            setAfter(e.target.value)
            setReviewedText(undefined)
          }}
        >
          {!target && (
            <option disabled value="">
              原段落已删除，请重新选择
            </option>
          )}
          {draft.blocks.map((b, i) => (
            <option key={b.id} value={b.id}>
              第 {i + 1} 段后 · {b.text.slice(0, 36) || '空白段落'}
            </option>
          ))}
        </select>
      </label>
      {stale && target && (
        <div className="stack">
          <p>插入位置或内容已有变化</p>
          <p className="quote">{target.text}</p>
          <label className="row">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewedText(e.target.checked ? target.text : undefined)}
            />
            已核对当前段落
          </label>
        </div>
      )}
      <label>
        段落预览
        <textarea
          data-focus
          className="field"
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!text.trim() || !target || (!!insert.source && !paper) || (stale && !reviewed)}
          onClick={() => apply({ ...insert, figure, text, draftId: draft.id, reviewedText }, after)}
        >
          {paper ? '插入段落与引用' : '插入段落'}
        </button>
      </div>
    </Dialog>
  )
}
