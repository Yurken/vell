import { useState } from 'react'
import type { EditProject, Project, Submission } from '../../shared/model'
import { Dialog } from '../../shared/ui'
import type { Venue } from '../venues/types'
import { VenuePicker } from './VenuePicker'
import { statuses } from './shared'
export { SubmittedCopy } from './SubmittedCopy'

type SubmissionFields = Pick<Submission, 'venueUrl' | 'venue' | 'deadline' | 'draftId' | 'status'>
type CommonProps = { onClose: () => void }

export function SubmissionDialog({
  project,
  initial,
  selection,
  edit,
  onSave,
  onClose,
}: CommonProps & {
  project: Project
  initial?: Submission
  selection?: Venue
  edit: EditProject
  onSave: (values: SubmissionFields) => void
}) {
  const [fields, setFields] = useState<SubmissionFields>({
    venue: initial?.venue ?? selection?.name ?? '',
    venueUrl: initial?.venueUrl ?? selection?.url,
    deadline: initial?.deadline ?? selection?.deadline ?? '',
    draftId: initial?.draftId ?? project.draftId,
    status: initial?.status ?? '准备中',
  })
  return (
    <Dialog title={initial ? '编辑投稿' : '新建投稿'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (fields.venue.trim()) onSave({ ...fields, venue: fields.venue.trim() })
        }}
      >
        <label>
          期刊或会议
          <input
            className="field"
            required
            data-focus
            value={fields.venue}
            onChange={(e) => setFields({ ...fields, venue: e.target.value, venueUrl: undefined })}
          />
        </label>
        <VenuePicker
          project={project}
          edit={edit}
          value={fields.venueUrl}
          choose={(v) => setFields({ ...fields, venue: v.name, venueUrl: v.url, deadline: v.deadline ?? '' })}
        />
        <label>
          文稿
          <select
            className="field"
            value={fields.draftId}
            disabled={!!initial?.snapshot || !!initial?.comments.length}
            onChange={(e) => setFields({ ...fields, draftId: e.target.value })}
          >
            {project.drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title || '未命名文稿'}
              </option>
            ))}
          </select>
        </label>
        <div className="row">
          <label className="fill">
            截止时间
            <input
              className="field"
              type="date"
              value={fields.deadline}
              onChange={(e) => setFields({ ...fields, deadline: e.target.value })}
            />
          </label>
          <label className="fill">
            状态
            <select
              className="field"
              value={fields.status}
              onChange={(e) => setFields({ ...fields, status: e.target.value as Submission['status'] })}
            >
              {statuses.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" disabled={!fields.venue.trim()}>
            保存投稿
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function CommentDialog({
  text = '',
  onClose,
  onSave,
}: CommonProps & {
  text?: string
  onSave: (value: string) => void
}) {
  const [value, setValue] = useState(text)
  return (
    <Dialog title={text ? '编辑审稿意见' : '添加审稿意见'} onClose={onClose}>
      <div className="stack">
        <textarea
          data-focus
          className="field"
          rows={7}
          aria-label="审稿意见原文"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <div className="actions">
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn primary" onClick={() => onSave(value.trim())} disabled={!value.trim()}>
            保存意见
          </button>
        </div>
      </div>
    </Dialog>
  )
}
