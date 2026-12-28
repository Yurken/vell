import type { Note } from '../../shared/model'
import { baseName, frontMatter, inline, noteTitle, previewBlocks } from './markdown'

export const keyOf = (title: string) => title.normalize('NFKC').trim().toLowerCase()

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
    const info = noteLinks(note)
    parsed.set(note.id, info)
    info.tags.forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1))
  }
  function resolve(note: Note, title: string) {
    const key = keyOf(title)
    const explicit = note.wikiTargets?.find((t) => keyOf(t.title) === key)
    const chosen = explicit && byId.get(explicit.noteId)
    if (explicit) return chosen ? [chosen] : []
    return byTitle.get(key) ?? []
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
  return { resolve, parsed, backlinks, tagCounts, byTitle }
}
export type NoteIndex = ReturnType<typeof indexNotes>

export function bindLink(note: Note, title: string, noteId: string) {
  const others = note.wikiTargets?.filter((t) => keyOf(t.title) !== keyOf(title)) ?? []
  note.wikiTargets = [...others, { title, noteId }]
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
