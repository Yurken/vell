import { uid, type Project, type Note, type NoteVersion } from '../../shared/model'
import { anchorAll, anchorLinks, bindLink, indexNotes, type NoteIndex } from './links'
import { noteTitle } from './markdown'

export function sameContent(note: Note, version: NoteVersion) {
  return (
    note.text === version.text &&
    JSON.stringify(note.premises ?? []) === JSON.stringify(version.premises ?? []) &&
    JSON.stringify(note.annotation) === JSON.stringify(version.annotation) &&
    JSON.stringify(note.wikiTargets ?? []) === JSON.stringify(version.wikiTargets ?? []) &&
    JSON.stringify(note.ambiguousLinks ?? []) === JSON.stringify(version.ambiguousLinks ?? [])
  )
}

export function saveVersion(note: Note, label = '', automatic = false) {
  const previous = note.versions ?? []
  if (automatic && previous[0] && sameContent(note, previous[0])) return previous[0]
  const saved: NoteVersion = {
    id: uid(),
    created: Date.now(),
    text: note.text,
    ...(note.premises && { premises: structuredClone(note.premises) }),
    ...(note.annotation && { annotation: structuredClone(note.annotation) }),
    label: label.trim() || undefined,
    automatic,
    wikiTargets: note.wikiTargets?.map((item) => ({ ...item })),
    ambiguousLinks: note.ambiguousLinks?.slice(),
  }
  // Bound automatic drafts by both revision count and note size. A deliberately
  // saved version always stays available, as does the most recent recovery draft.
  let count = 0,
    size = 0
  note.versions = [saved, ...previous].filter((v) => {
    if (!v.automatic) return true
    count++
    size += v.text.length
    for (const item of v.premises ?? []) size += item.source.quote.length + (item.scope?.length ?? 0)
    return count === 1 || (count <= 12 && size <= 2_000_000)
  })
  return saved
}

export function changeText(
  project: Pick<Project, 'notes'>,
  id: string,
  text: string,
  index: NoteIndex,
  checkpoint: boolean,
  binding?: { title: string; id: string },
) {
  const target = project.notes.find((n) => n.id === id)
  if (!target || (target.text === text && !binding)) return
  const renamed = noteTitle(target) !== noteTitle({ ...target, text })
  if (renamed) anchorAll(project.notes, index)
  else if (checkpoint) anchorLinks(target, index)
  if (checkpoint && target.text.trim()) saveVersion(target, '', true)
  target.text = text
  target.modified = Date.now()
  if (binding) bindLink(target, binding.title, binding.id)
  anchorLinks(target, index)
}

export function restoreVersion(p: Project, id: string, versionId: string) {
  const note = p.notes.find((n) => n.id === id)
  const version = note?.versions?.find((v) => v.id === versionId)
  if (!note || !version || sameContent(note, version)) return false
  anchorAll(p.notes)
  saveVersion(note, '恢复前的草稿', true)
  note.text = version.text
  if (version.premises) note.premises = structuredClone(version.premises)
  else delete note.premises
  if (version.annotation) note.annotation = structuredClone(version.annotation)
  else delete note.annotation
  note.wikiTargets = version.wikiTargets?.map((t) => ({ ...t }))
  note.ambiguousLinks = version.ambiguousLinks?.slice()
  note.modified = Date.now()
  anchorLinks(note, indexNotes(p.notes))
  return true
}
