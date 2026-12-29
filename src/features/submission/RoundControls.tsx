import { useLayoutEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { uid, type EditProject, type Submission } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { archived, checklist } from './revisions'

export function Checklist({
  entry,
  edit,
  locked,
  focusId,
  clearFocus,
}: {
  entry: Submission
  edit: EditProject
  locked: boolean
  focusId?: string
  clearFocus: () => void
}) {
  const [label, setLabel] = useState('')
  const target = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (!focusId) return
    const item = target.current
    const details = item?.closest('details')
    if (item && details) {
      details.open = true
      if (item.disabled) details.querySelector('summary')?.focus()
      else item.focus()
      item.scrollIntoView({ block: 'nearest' })
    }
    clearFocus()
  }, [focusId, clearFocus])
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
              ref={item.id === focusId ? target : undefined}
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
