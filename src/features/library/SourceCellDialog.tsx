import { useMemo, useState } from 'react'
import type { Paper } from '../../shared/model'
import { CancelEdit, TaskPanel } from '../../shared/ui'
import { CellReview } from './CellReview'
import { columns, keys, type Column } from './shared'
import { sameAnchor } from './reviewHistory'
import type { CaptureProps } from './SourceCellAction'
import { SourceNotePicker } from './SourceNotePicker'
import { fromSource, reviewIncoming, commitIncoming, type IncomingCell } from './sourceCell'

type Props = CaptureProps & { paper: Paper; close: () => void; finish: () => void }
export default function SourceCellDialog({ project, paper, source, note, text, edit, close, finish }: Props) {
  const [initial] = useState(() => ({
    ...fromSource(paper, source, note?.text ?? text ?? '', note?.id),
    projectId: project.id,
    note: note && structuredClone(note),
  }))
  const [field, setField] = useState(initial.field)
  const [form, setForm] = useState<IncomingCell['form']>(initial.form)
  const [confirm, setConfirm] = useState(false)
  const [join, setJoin] = useState(false)
  const [stale, setStale] = useState(false)
  const base = initial.cells.get(field)!
  const incoming = { projectId: initial.projectId, field, base, form, note: initial.note }
  const notes = useMemo(
    () => project.notes.filter((item) => sameAnchor(item.source, form.source)),
    [project.notes, form.source],
  )
  const review = reviewIncoming(project, paper, incoming)
  const { next, needsReview, issue } = review
  const disabled =
    !!issue || stale || !next.text || !review.changed || (needsReview && !confirm) || (review.join && !join)
  function patch(fields: Partial<IncomingCell['form']>) {
    setConfirm(false)
    setForm({ ...form, ...fields })
  }
  function submit() {
    if (disabled) return
    let accepted = false
    edit((p) => {
      accepted = commitIncoming(p, incoming, confirm, join)
    })
    if (accepted) finish()
    else setStale(true)
  }
  return (
    <TaskPanel title="填入对比表" onClose={close} draft={{ field, form, join }}>
      <div className="stack lib-cell-edit">
        <div className="cut" title={paper.title}>
          {paper.title}
        </div>
        <select
          className="field"
          aria-label="对比列"
          value={field}
          onChange={(e) => {
            setField(e.target.value as Column)
            patch({ checked: false, selected: false })
          }}
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {columns[k]}
              {initial.cells.get(k)?.text.trim() ? ' · 已填写' : ''}
            </option>
          ))}
        </select>
        <textarea
          className="field"
          data-focus
          rows={3}
          aria-label="对比内容"
          value={form.text}
          onChange={(e) => patch({ text: e.target.value, checked: false, selected: false })}
        />
        {!initial.note && (
          <SourceNotePicker
            notes={notes}
            noteId={form.noteId}
            change={(noteId) => patch({ noteId, checked: false, selected: false })}
          />
        )}
        <CellReview
          {...{ project, paper, field, base, form, next, needsReview, confirm, setConfirm, patch }}
        />
        {review.join && (
          <label className="row">
            <input type="checkbox" checked={join} onChange={(e) => setJoin(e.target.checked)} />
            加入当前对比
          </label>
        )}
        {(issue || stale) && <span role="alert">{issue || '对比表已变化，请重新核对。'}</span>}
        {!review.changed && next.text && <span className="muted">已填入此项</span>}
        <div className="actions wrap">
          <CancelEdit />
          <button type="button" className="btn primary" disabled={disabled} onClick={submit}>
            保存
          </button>
        </div>
      </div>
    </TaskPanel>
  )
}
