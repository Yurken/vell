import { useState } from 'react'
import type { Archive } from './shared'

export function DraftPicker({
  draft,
  busy,
  cancel,
  verify,
}: {
  draft: Archive
  busy: boolean
  cancel: () => void
  verify: (ids: string[]) => void
}) {
  const [ids, select] = useState([draft.active])
  return (
    <>
      <div className="scroller results">
        {draft.projects.map((p) => (
          <label className="list-row" key={p.id}>
            <input
              type="checkbox"
              disabled={busy}
              checked={ids.includes(p.id)}
              onChange={(e) =>
                select(e.currentTarget.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id))
              }
            />
            <span className="fill cut" title={p.name}>
              {p.name}
            </span>
            <span className="muted">
              {p.papers.length} 篇文献 · {p.notes.length} 条笔记 · {p.drafts.length} 篇文稿
            </span>
          </label>
        ))}
      </div>
      <p className="hint">
        <strong>草稿不含原件。</strong>恢复前会核对本机的 PDF 和实验附件。
      </p>
      <div className="actions">
        <button className="btn" onClick={cancel}>
          {busy ? '停止核对' : '返回'}
        </button>
        <button className="btn primary" disabled={!ids.length || busy} onClick={() => verify(ids)}>
          核对所选项目
        </button>
      </div>
    </>
  )
}
