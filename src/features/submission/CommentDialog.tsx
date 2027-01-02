import { useState } from 'react'
import { CancelEdit, TaskPanel } from '../../shared/ui'

export function CommentDialog({
  text = '',
  onClose,
  onSave,
}: {
  onClose: () => void
  text?: string
  onSave: (value: string) => void
}) {
  const [value, setValue] = useState(text)
  return (
    <TaskPanel draft={value} title={text ? '编辑审稿意见' : '添加审稿意见'} onClose={onClose}>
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
          <CancelEdit />
          <button className="btn primary" onClick={() => onSave(value.trim())} disabled={!value.trim()}>
            保存意见
          </button>
        </div>
      </div>
    </TaskPanel>
  )
}
