import type { Note, Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { evidenceChanged, sameAnchor } from './reviewHistory'
import type { CellVersion } from './types'

export function notesBySource(notes: Note[]) {
  const groups = new Map<string, Note[]>()
  for (const note of notes) {
    if (!note.source) continue
    const key = anchorKey(note.source)
    const group = groups.get(key) ?? []
    group.push(note)
    groups.set(key, group)
  }
  return groups
}

export function matchesNote(notes: Note[], source: Source, noteId?: string) {
  if (noteId === undefined) return true
  const found = notes.filter((item) => item.id === noteId)
  return !!noteId && found.length === 1 && sameAnchor(found[0].source, source)
}

// Stored evidence remains readable after a note is removed. A new link,
// including one chosen before visiting the PDF, must still resolve on save.
export function validNoteLink(notes: Note[], version: CellVersion, base: CellVersion, origin: CellVersion) {
  return (
    !version.noteId ||
    !evidenceChanged(base, version) ||
    !evidenceChanged(origin, version) ||
    (!!version.source && matchesNote(notes, version.source, version.noteId))
  )
}
