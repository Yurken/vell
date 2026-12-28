import { useState } from 'react'
import type { Project, Submission } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import { download } from '../../shared/files'
import { responseLetter } from './reviewState'

export function ResponseDialog({
  project,
  entry,
  onClose,
}: {
  project: Project
  entry: Submission
  onClose: () => void
}) {
  const [paragraphs, include] = useState(false)
  const [partial, allow] = useState(false)
  const ready = entry.comments.filter((c) => c.resolved && c.reply.trim()).length
  const pending = entry.comments.length - ready
  const text = responseLetter(entry, paragraphs, project)
  return (
    <Dialog title="审稿回复" onClose={onClose}>
      <div className="row wrap">
        <span className="muted fill">
          已处理 {ready} / {entry.comments.length} 条
        </span>
        <label className="row">
          <input type="checkbox" checked={paragraphs} onChange={(e) => include(e.target.checked)} />
          附上关联段落
        </label>
      </div>
      <textarea
        className="field"
        aria-label="回复信预览"
        readOnly
        rows={15}
        value={text}
        placeholder="标记已处理后，回复将按原编号排入此处。"
      />
      {!!pending && !!ready && (
        <label className="row">
          <input type="checkbox" checked={partial} onChange={(e) => allow(e.target.checked)} />
          跳过 {pending} 条待回复意见，只导出已处理的部分
        </label>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!text || (!!pending && !partial)}
          onClick={() =>
            download(
              entry.venue + '-第' + (entry.round ?? 1) + '轮-回复' + (pending ? '-部分' : '') + '.md',
              text,
              'text/markdown',
            )
          }
        >
          导出回复信
        </button>
      </div>
    </Dialog>
  )
}
