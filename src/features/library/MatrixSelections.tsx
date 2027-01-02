import { useState } from 'react'
import { X } from 'lucide-react'
import type { Source, Paper } from '../../shared/model'
import { TaskPanel, IconButton } from '../../shared/ui'
import { anchorKey } from '../reader/annotations'

type Row = { source: Source; title: string; code: string }
type Props = {
  items: Source[]
  papers: Paper[]
  remove: (s: Source) => void
  locate: (s: Source) => void
}
function Originals({ rows, locate, close }: { rows: Row[]; locate: (s: Source) => void; close: () => void }) {
  const [left, first] = useState(rows[0].code)
  const [right, second] = useState(rows.find((r) => r.source.paperId !== rows[0].source.paperId)!.code)
  const a = rows.find((r) => r.code === left)
  const b = rows.find((r) => r.code === right)
  if (!a || !b || a.source.paperId === b.source.paperId)
    return (
      <TaskPanel placement="wide" title="原文对照" onClose={close}>
        选材已变更，请重新选择。
      </TaskPanel>
    )
  function side(row: Row, label: string, other: Row, choose: (code: string) => void) {
    return (
      <div className="stack">
        <select
          className="field"
          aria-label={label}
          value={row.code}
          onChange={(e) => choose(e.target.value)}
        >
          {rows
            .filter((r) => r.source.paperId !== other.source.paperId)
            .map((r) => (
              <option key={r.code} value={r.code}>
                {r.code} · {r.title}
              </option>
            ))}
        </select>
        <blockquote key={row.code} className="quote">
          {row.source.quote}
        </blockquote>
        <button
          className="link"
          onClick={() => {
            close()
            locate(row.source)
          }}
        >
          定位 {row.code} · 第 {row.source.page} 页
        </button>
      </div>
    )
  }
  return (
    <TaskPanel placement="wide" title="原文对照" onClose={close}>
      <div className="matrix-originals">
        {side(a, '左侧原文', b, first)}
        {side(b, '右侧原文', a, second)}
      </div>
    </TaskPanel>
  )
}

export function MatrixSelections({ items, papers, remove, locate }: Props) {
  const [open, show] = useState(false)
  const docs = new Map(papers.map((paper, i) => [paper.id, i + 1 + ' · ' + paper.title]))
  const rows = items.map((source, i) => ({
    source,
    code: 'E' + (i + 1),
    title: docs.get(source.paperId) + ' · 第 ' + source.page + ' 页',
  }))
  const multiple = new Set(items.map((s) => s.paperId)).size > 1
  return (
    <>
      <div className="scroller capture-chosen">
        {rows.map(({ source, code, title }) => (
          <div className="row" key={anchorKey(source)}>
            <span className="muted">{code}</span>
            <details className="fill">
              <summary>{title}</summary>
              <blockquote className="quote">{source.quote}</blockquote>
              <button className="link" onClick={() => locate(source)}>
                定位 {code} · 第 {source.page} 页
              </button>
            </details>
            <IconButton label={'移除 ' + code} onClick={() => remove(source)}>
              <X />
            </IconButton>
          </div>
        ))}
      </div>
      {multiple && (
        <div className="row">
          <button className="ghost" onClick={() => show(true)}>
            原文对照
          </button>
        </div>
      )}
      {multiple && open && <Originals rows={rows} locate={locate} close={() => show(false)} />}
    </>
  )
}
