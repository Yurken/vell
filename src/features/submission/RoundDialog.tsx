import { useState } from 'react'
import type { EditProject, Submission, Project } from '../../shared/model'
import { TaskPanel, CancelEdit, WarningNote } from '../../shared/ui'
import { VenuePicker } from './VenuePicker'
import type { NextRound } from './revisions'

export function RoundDialog({
  entry,
  project,
  edit,
  transfer,
  submit,
  onClose,
}: {
  entry: Submission
  project: Project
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
    <TaskPanel draft={{ venue, venueUrl, deadline, carry }} title={title} onClose={onClose}>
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
      <WarningNote id="round-read-only" title="本轮送审稿、审稿回复和清单将转为只读。">
        继续使用当前文稿，仅保存本地记录。
      </WarningNote>
      <div className="actions">
        <CancelEdit />
        <button
          className="btn primary"
          aria-describedby="round-read-only"
          disabled={!venue.trim() || (transfer && venue.trim() === entry.venue)}
          onClick={() => submit({ transfer, venue, venueUrl, deadline, carry })}
        >
          {transfer ? '建立转投记录' : '开始下一轮'}
        </button>
      </div>
    </TaskPanel>
  )
}
