import type { Note, NoteView, Project } from '../../shared/model'

export type ViewFields = Partial<Omit<NoteView, 'id' | 'modified'>>
const positive = (n?: number) => (n !== undefined && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)

function clean(note: Note, fields: ViewFields): NoteView {
  const start = Math.min(note.text.length, positive(fields.start))
  const end = Math.min(note.text.length, Math.max(start, positive(fields.end)))
  return {
    id: note.id,
    modified: note.modified,
    start,
    end,
    top: positive(fields.top),
    ...(fields.backward && start < end && { backward: true }),
    ...(fields.previewTop !== undefined && { previewTop: positive(fields.previewTop) }),
    ...(fields.listTop !== undefined && { listTop: positive(fields.listTop) }),
  }
}

export function savedView(p: Pick<Project, 'noteViews'>, note: Note) {
  const saved = p.noteViews?.find((v) => v.id === note.id)
  return clean(note, saved?.modified === note.modified ? saved : { listTop: saved?.listTop })
}

// A delayed scroll must never restore a selection from a different revision.
// This is also called by shallow edits; never mutate the previous array or its entries.
export function recordView(p: Project, id: string, updated: number, fields: ViewFields) {
  const note = p.notes.find((n) => n.id === id)
  if (!note || note.modified !== updated) return
  const next = clean(note, { ...savedView(p, note), ...fields })
  p.noteViews = [next, ...(p.noteViews ?? []).filter((v) => v.id !== id).slice(0, 99)]
}

export function positionOf(t: HTMLTextAreaElement) {
  return {
    start: t.selectionStart,
    end: t.selectionEnd,
    backward: t.selectionDirection === 'backward',
    top: positive(t.scrollTop),
  }
}
