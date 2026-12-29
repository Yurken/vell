import type { Note } from '../../shared/model'
import { noteTitle } from '../notes/markdown'

type Props = {
  notes?: Note[]
  noteId?: string
  label?: string
  change: (id?: string) => void
}

export function SourceNotePicker({ notes, noteId, label = '关联笔记', change }: Props) {
  if (!notes?.length && !noteId) return null
  return (
    <select
      className="field"
      aria-label={label}
      value={noteId ?? ''}
      onChange={(e) => change(e.target.value || undefined)}
    >
      <option value="">仅关联原文</option>
      {noteId && !notes?.some((n) => n.id === noteId) && (
        <option value={noteId} disabled>
          原笔记不可用
        </option>
      )}
      {notes?.map((note, i) => (
        <option key={note.id} value={note.id} title={note.text}>
          笔记 {i + 1} · {noteTitle(note).slice(0, 72)}
        </option>
      ))}
    </select>
  )
}
