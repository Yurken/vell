import { maxNoteTitle, uid, type Block, type Note, type Project, type Source } from '../../shared/model'
import { anchorAll, boundId, description, indexNotes, keyOf } from './links'
import { noteTitle } from './markdown'
import { premiseSources } from './premises'

export function duplicateNote(p: Project, id: string) {
  const original = p.notes.find((n) => n.id === id)
  if (!original) return
  const index = indexNotes(p.notes)
  anchorAll(p.notes, index)
  const base = noteTitle(original).replace(/[\r\n]+/g, ' ')
  let title: string
  let number = 1
  do {
    const suffix = number === 1 ? ' · 副本' : ' · 副本 ' + number
    title =
      base
        .slice(0, maxNoteTitle - suffix.length)
        .replace(/[\uD800-\uDBFF]$/, '')
        .trimEnd() + suffix
    number++
  } while (index.byTitle.has(keyOf(title)))
  // Preserve the cited evidence and outbound links, with an independent history and identity.
  const { text, source, web, annotation, wikiTargets, ambiguousLinks } = original
  const copy: Note = {
    id: uid(),
    title,
    text,
    modified: Date.now(),
    ...(source && { source: structuredClone(source) }),
    ...(original.premises && { premises: structuredClone(original.premises) }),
    ...(web && { web: structuredClone(web) }),
    ...(annotation && { annotation: structuredClone(annotation) }),
    ...(wikiTargets && { wikiTargets: structuredClone(wikiTargets) }),
    ...(ambiguousLinks && { ambiguousLinks: ambiguousLinks.slice() }),
  }
  p.notes.unshift(copy)
  p.noteFilter = ''
  p.noteId = copy.id
}

export function moveToTrash(p: Project, id: string, next?: string) {
  const position = p.notes.findIndex((n) => n.id === id)
  if (position === -1) return false
  anchorAll(p.notes)
  const [note] = p.notes.splice(position, 1)
  ;(p.deletedNotes ??= []).unshift({ note, position, deleted: Date.now() })
  if (p.noteId === id) p.noteId = next ?? p.notes[Math.min(position, p.notes.length - 1)]?.id
  if (!p.notes.length) p.noteFilter = ''
  return true
}

export function recoverNote(p: Project, id: string) {
  const entry = p.deletedNotes?.find((row) => row.note.id === id)
  if (!entry || p.notes.some((note) => note.id === id)) return false
  anchorAll(p.notes)
  p.notes.splice(Math.max(0, Math.min(entry.position, p.notes.length)), 0, entry.note)
  p.deletedNotes = p.deletedNotes?.filter((row) => row.note.id !== id)
  anchorAll(p.notes)
  p.noteId = id
  p.noteFilter = ''
  return true
}

function sameSource(a?: Source, b?: Source) {
  if (!a || !b || a.paperId !== b.paperId || a.page !== b.page || (!a.quote && !a.rect)) return false
  return (
    a.quote === b.quote &&
    a.start === b.start &&
    a.end === b.end &&
    JSON.stringify(a.rect) === JSON.stringify(b.rect)
  )
}

export function impact(p: Project, note: Note, index = indexNotes(p.notes)) {
  const incoming = index.backlinks.get(note.id) ?? []
  const uncertain = p.notes.filter(
    (n) =>
      n.id !== note.id &&
      index.parsed.get(n.id)?.links.some((title) => {
        if (boundId(n, title)) return false
        const targets = index.byTitle.get(keyOf(title)) ?? []
        return targets.length > 1 && targets.some((row) => row.id === note.id)
      }),
  )
  function display(n: Note) {
    const title = noteTitle(n)
    return (index.byTitle.get(keyOf(title))?.length ?? 0) > 1 ? title + ' · ' + description(n) : title
  }
  const links = incoming.map(display)
  const possible = uncertain.map(display)
  const versions = p.notes.flatMap((n) => {
    if (n.id === note.id) return []
    const count = n.versions?.filter((v) => v.wikiTargets?.some((t) => t.noteId === note.id)).length
    return count ? [display(n) + ' · ' + count + ' 个版本'] : []
  })
  const drafts: string[] = [],
    shared: string[] = []
  function uses(label: string, blocks: Block[]) {
    const direct: number[] = [],
      other: number[] = []
    blocks.forEach((block, i) => {
      if (block.noteId === note.id) direct.push(i + 1)
      else if (!block.noteId && sameSource(block.source, note.source)) other.push(i + 1)
    })
    if (direct.length) drafts.push(label + ' · 第 ' + direct.join('、') + ' 段')
    if (other.length) shared.push(label + ' · 第 ' + other.join('、') + ' 段')
  }
  for (const draft of p.drafts) {
    uses(draft.title, draft.blocks)
    for (const v of draft.versions)
      uses(draft.title + ' · ' + (v.label || new Date(v.created).toLocaleString('zh-CN')), v.blocks)
  }
  for (const sub of p.submissions) if (sub.snapshot) uses(sub.venue + ' · 送审稿', sub.snapshot.blocks)
  return { links, versions, possible, drafts, shared }
}

export function pickedNotes(p: Project, ids: Set<string>) {
  const byId = new Map(p.notes.map((note) => [note.id, note]))
  return Array.from(ids).flatMap((id) => byId.get(id) ?? [])
}

export function notePayload(notes: Note[]) {
  const items = notes.map((note) => ({
    text: note.text.trim() ? note.text : note.source?.quote || '',
    source: note.source,
    extraSources: premiseSources(note),
    noteId: note.id,
  }))
  return items.length === 1 ? items[0] : { text: '', items }
}
