import { VenuePicker } from './VenuePicker'
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { uid, type EditProject, type Submission } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { archived, checklist, type NextRound } from './revisions'

export function Checklist({
  entry,
  edit,
  locked,
}: {
  entry: Submission
  edit: EditProject
  locked: boolean
}) {
  const [label, setLabel] = useState('')
  const rows = checklist(entry)
  function update(items: typeof rows) {
    edit((project) => {
      const s = project.submissions.find((item) => item.id === entry.id)
      if (s && !archived(project, s.id)) s.checklist = items
    })
  }
  return (
    <details className="submission-checks">
      <summary>
        投稿清单 · {rows.filter((item) => item.done).length}/{rows.length}
      </summary>
      {rows.map((item) => (
        <div className="row" key={item.id}>
          <label className="row fill">
            <input
              type="checkbox"
              disabled={locked}
              checked={item.done}
              onChange={() => update(rows.map((r) => (r.id === item.id ? { ...r, done: !r.done } : r)))}
            />
            {item.label}
          </label>
          {!locked && (
            <IconButton
              label={'移除清单项 ' + item.label}
              onClick={() => update(rows.filter((r) => r.id !== item.id))}
            >
              <X />
            </IconButton>
          )}
        </div>
      ))}
      {!locked && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            if (!label.trim()) return
            update([...rows, { id: uid(), label: label.trim(), done: false }])
            setLabel('')
          }}
        >
          <input
            className="field fill"
            aria-label="新增清单项"
            placeholder="添加核对事项"
            maxLength={160}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
          <button className="btn" disabled={!label.trim()}>
            <Plus />
            添加事项
          </button>
        </form>
      )}
    </details>
  )
}

export function RoundDialog({
  entry,
  project,
  edit,
  transfer,
  submit,
  onClose,
}: {
  entry: Submission
  project: import('../../shared/model').Project
  edit: EditProject
  transfer: boolean
  submit: (options: NextRound) => void
  onClose: () => void
}) {
  const [venueUrl, url] = useState<string>()
  const [venue, setVenue] = useState(transfer ? '' : entry.venue)
  const [deadline, setDeadline] = useState('')
  const [carry, setCarry] = useState(false)
  const pending = entry.comments.filter((c) => !c.resolved).length
  const title = transfer ? '转投' : '新建返修轮次'
  return (
    <Dialog title={title} onClose={onClose}>
      {transfer ? (
        <label>
          转投期刊或会议
          <input
            className="field"
            data-focus
            value={venue}
            onChange={(e) => {
              setVenue(e.target.value)
              url(undefined)
            }}
          />
        </label>
      ) : (
        <p>
          {entry.venue} · 第 {(entry.round ?? 1) + 1} 轮
        </p>
      )}
      {transfer && (
        <VenuePicker
          project={project}
          edit={edit}
          value={venueUrl}
          choose={(v) => {
            setVenue(v.name)
            url(v.url)
            setDeadline(v.deadline ?? '')
          }}
        />
      )}
      <label>
        截止时间
        <input className="field" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
      </label>
      {!transfer && pending > 0 && (
        <label className="row">
          <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
          复制 {pending} 条待回复意见及回复草稿
        </label>
      )}
      <p className="muted">继续使用当前文稿。本轮送审稿、审稿回复和清单将转为只读。此操作仅保存本地记录。</p>
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!venue.trim() || (transfer && venue.trim() === entry.venue)}
          onClick={() => submit({ transfer, venue, venueUrl, deadline, carry })}
        >
          {transfer ? '建立转投记录' : '开始下一轮'}
        </button>
      </div>
    </Dialog>
  )
}
