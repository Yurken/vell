import type { Note, Project, Source } from '../../shared/model'
import { digest } from '../attachments/files'
import { bindLink, boundId, indexNotes, keyOf, needsChoice } from '../notes/links'
import { indexTraces } from '../annotations/traceIndex'
import { noteTitle } from '../notes/markdown'

export type TransferredNote = Pick<Note, 'id' | 'title' | 'text' | 'premises'> & { source: Source; originalId: string }

// Independent local IDs also identify a previous copy after its text changes.
// Keep source project, chat, and note IDs out of the destination workspace.
export async function noteIds(to: string, from: Project, paperId: string) {
  const notes = from.notes.filter((n) => n.source?.paperId === paperId)
  const ids = new Map<string, string>()
  const encoder = new TextEncoder()
  for (let i = 0; i < notes.length; i += 64) {
    await Promise.all(
      notes.slice(i, i + 64).map(async (n) => {
        const input = JSON.stringify(['vell-note', to, from.id, paperId, n.id])
        ids.set(n.id, (await digest(encoder.encode(input))).slice(0, 32))
      }),
    )
  }
  return ids
}

function preserveLocalLinks(notes: Note[], incoming: Note[]) {
  const titles = new Set(incoming.map((n) => keyOf(noteTitle(n))))
  const index = indexNotes(notes)
  for (const n of notes) {
    for (const title of index.parsed.get(n.id)?.links ?? []) {
      // Adding a copy cannot silently resolve an unbound or ambiguous local link.
      if (!titles.has(keyOf(title)) || boundId(n, title) || needsChoice(n, title)) continue
      const matches = index.resolve(n, title)
      if (matches.length === 1) bindLink(n, title, matches[0].id)
      else (n.ambiguousLinks ??= []).push(title)
    }
  }
}

export function bringNotes(
  target: Project,
  origin: Project,
  items: TransferredNote[],
  selectedMarks: Map<string, string>,
) {
  const trace = selectedMarks.size ? indexTraces(origin.papers) : undefined
  if (!items.length) return
  const old = indexNotes(origin.notes)
  const ids = new Map(items.map((n) => [n.originalId, n.id]))
  const incoming = items.map(({ id, originalId, title, text, source, premises }) => {
    const note: Note = { id, text, source: structuredClone(source), modified: Date.now() }
    if (title) note.title = title
    if (premises) note.premises = structuredClone(premises)
    const original = old.byId.get(originalId)!
    const link = original.annotation
    const mark = link && selectedMarks.get(link.id)
    // Only copy an explicit pair. A prior correction is private history, so it
    // must not follow a note after the selected mark has changed.
    if (link && mark && link.paperId === source.paperId && trace?.(original)?.status === 'same') {
      const { field, text, start } = link
      note.annotation = {
        id: mark,
        paperId: source.paperId,
        field,
        text,
        ...(start !== undefined && { start }),
      }
    }
    for (const title of old.parsed.get(originalId)?.links ?? []) {
      const matches = old.resolve(original, title)
      const newId = matches.length === 1 && ids.get(matches[0].id)
      if (newId) bindLink(note, title, newId)
      else (note.ambiguousLinks ??= []).push(title)
    }
    return note
  })
  preserveLocalLinks(target.notes, incoming)
  target.notes.unshift(...incoming)
}
