import type { Note } from '../../shared/model'
import { baseName, frontMatter, inline, noteTitle, previewBlocks } from './markdown'

export const keyOf = (title: string) => title.normalize('NFKC').trim().toLowerCase()

export function boundId(note: Note, title: string) {
  const key = keyOf(title)
  return note.wikiTargets?.find((t) => keyOf(t.title) === key)?.noteId
}

export function needsChoice(note: Note, title: string) {
  const key = keyOf(title)
  return note.ambiguousLinks?.some((name) => keyOf(name) === key) ?? false
}

export function noteLinks(note: Note) {
  const tags = new Set(frontMatter(note.text).tags.map(keyOf))
  const targets = new Map<string, string>()
  for (const block of previewBlocks(note.text)) {
    if (block.kind === 'code') continue
    for (const token of inline(block.text)) {
      if (token.kind === 'link' && token.title) targets.set(keyOf(token.title), token.title)
      if (token.kind === 'tag') tags.add(keyOf(token.value))
    }
  }
  return { tags, links: [...targets.values()] }
}

const parsedNotes = new WeakMap<Note, { text: string; info: ReturnType<typeof noteLinks> }>()
function parsedLinks(note: Note) {
  const cached = parsedNotes.get(note)
  if (cached?.text === note.text) return cached.info
  const info = noteLinks(note)
  parsedNotes.set(note, { text: note.text, info })
  return info
}

export function indexNotes(notes: Note[]) {
  const byId = new Map(notes.map((n) => [n.id, n]))
  const byTitle = new Map<string, Note[]>()
  const parsed = new Map<string, ReturnType<typeof noteLinks>>()
  const backlinks = new Map<string, Note[]>()
  const tagCounts = new Map<string, number>()
  for (const note of notes) {
    const titles = new Set([noteTitle(note), baseName(note.fileName)].map(keyOf))
    for (const key of titles) {
      if (!key) continue
      const list = byTitle.get(key) ?? []
      list.push(note)
      byTitle.set(key, list)
    }
    const info = parsedLinks(note)
    parsed.set(note.id, info)
    info.tags.forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1))
  }
  function resolve(note: Note, title: string) {
    const key = keyOf(title)
    const explicit = boundId(note, title)
    const chosen = explicit && byId.get(explicit)
    if (explicit) return chosen ? [chosen] : []
    const matches = byTitle.get(key) ?? []
    return matches.length === 1 && needsChoice(note, title) ? [] : matches
  }
  for (const note of notes) {
    const seen = new Set<string>()
    for (const title of parsed.get(note.id)?.links ?? []) {
      const targets = resolve(note, title)
      if (targets.length !== 1) continue
      const to = targets[0].id
      if (to === note.id || seen.has(to)) continue
      seen.add(to)
      const list = backlinks.get(to) ?? []
      list.push(note)
      backlinks.set(to, list)
    }
  }
  return { resolve, parsed, backlinks, tagCounts, byTitle, byId }
}
export type NoteIndex = ReturnType<typeof indexNotes>

export function bindLink(note: Note, title: string, noteId: string) {
  const others = note.wikiTargets?.filter((t) => keyOf(t.title) !== keyOf(title)) ?? []
  note.wikiTargets = [...others, { title, noteId }]
  if (note.ambiguousLinks) note.ambiguousLinks = note.ambiguousLinks.filter((t) => keyOf(t) !== keyOf(title))
}

// Keep a unique title's destination before a rename, import or deletion
// can change the title index. A previous ambiguity always needs a choice.
export function anchorLinks(note: Note, index: NoteIndex, links = noteLinks(note).links) {
  if (!links.length && !note.wikiTargets && !note.ambiguousLinks) return
  const keys = new Set(links.map(keyOf))
  if (note.wikiTargets) note.wikiTargets = note.wikiTargets.filter((t) => keys.has(keyOf(t.title)))
  if (note.ambiguousLinks) note.ambiguousLinks = note.ambiguousLinks.filter((t) => keys.has(keyOf(t)))
  const bound = new Set(note.wikiTargets?.map((t) => keyOf(t.title)))
  const unresolved = new Set(note.ambiguousLinks?.map(keyOf))
  for (const title of links) {
    const key = keyOf(title)
    if (bound.has(key) || unresolved.has(key)) continue
    const matches = index.byTitle.get(key) ?? []
    if (matches.length === 1) (note.wikiTargets ??= []).push({ title, noteId: matches[0].id })
    else if (matches.length > 1) (note.ambiguousLinks ??= []).push(title)
  }
}
export function anchorAll(notes: Note[], index = indexNotes(notes)) {
  for (const note of notes) anchorLinks(note, index, index.parsed.get(note.id)?.links)
}

export function linkFor(note: Note, other: Note) {
  const clean = (title: string) =>
    title
      .replace(/[[\]|#\n\r]/g, ' ')
      .trim()
      .slice(0, 220)
  const base = baseName(clean(noteTitle(other))) || '未命名笔记'
  const keys = new Set(noteLinks(note).links.map(keyOf))
  let title = base
  const name = clean(baseName(other.fileName))
  if (keys.has(keyOf(title)) && boundId(note, title) !== other.id && name) title = name
  for (let n = 2; keys.has(keyOf(title)) && boundId(note, title) !== other.id; n++) title = base + ' · ' + n
  return { title, markup: '[[' + title + (title === base ? '' : '|' + base) + ']]' }
}

export function description(note: Note) {
  const body = frontMatter(note.text).body
  const preview = body
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim() && !/^#{1,6}\s+/.test(line))
    .join(' ')
  return (
    [note.fileName, preview.slice(0, 90)].filter(Boolean).join(' · ') ||
    new Date(note.modified).toLocaleString('zh-CN')
  )
}
