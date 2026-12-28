import type { Note, NoteVersion } from '../../shared/model'
import { keyOf, noteLinks } from '../notes/links'
import { noteTitle } from '../notes/markdown'
import type { Row } from './legacyShared'

// Mirrors the legacy Wiki's normalize_slug. A slug was unique only inside a
// research interest. Resolve by stable id or by that scoped index, never by
// an unqualified filename across projects or research interests.
export function slug(value = '') {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{Alphabetic}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
}

export type Page = { row: Row; note: Note }
type Edge = { target?: string; count: number }
type Lookup = Map<string, string | null>
function add(map: Lookup, name: string, id: string) {
  if (!name) return
  map.set(name, map.has(name) && map.get(name) !== id ? null : id)
}
type Names = { slugs: Lookup; titles: Lookup }

function lookup(groups: Map<string, Names>, scope: string, title: string) {
  const names = groups.get(scope)
  if (!names) return
  const name = slug(title)
  return names.slugs.has(name) ? names.slugs.get(name) : names.titles.get(keyOf(title))
}

export function wikiLinks(pages: Map<string, Page>, rows: Row[], issues: string[]) {
  const groups = new Map<string, Names>()
  const edges = new Map<string, Map<string, Edge>>()
  for (const { row, note } of pages.values()) {
    const scope = row.research_interest_id || ''
    const names = groups.get(scope) ?? { slugs: new Map(), titles: new Map() }
    add(names.slugs, slug(row.slug), note.id)
    for (const title of [row.title, noteTitle(note)]) if (title) add(names.titles, keyOf(title), note.id)
    groups.set(scope, names)
  }

  let skipped = 0,
    unresolved = 0,
    mapped = 0,
    generated = 0
  for (const row of rows) {
    const page = pages.get(row.from_page_id)
    const target = row.to_page_id ? pages.get(row.to_page_id) : undefined
    const rawName = row.target_slug || target?.row.slug || target?.row.title || ''
    const name = rawName.length <= 1500 ? slug(rawName) : ''
    if (!page || !name || name.length > 500) {
      skipped++
      continue
    }
    const scope = page.row.research_interest_id || ''
    const id = row.to_page_id
      ? target && (target.row.research_interest_id || '') === scope
        ? target.note.id
        : undefined
      : groups.get(scope)?.slugs.get(name) || undefined
    const group = edges.get(row.from_page_id) ?? new Map<string, Edge>()
    const before = group.get(name)
    group.set(name, {
      target: before && before.target !== id ? undefined : id,
      count: (before?.count ?? 0) + 1,
    })
    edges.set(row.from_page_id, group)
  }

  // Limit expansions caused by one unusually long id occurring in many links.
  // No body text is expanded recursively, including circular and self-links.
  function reserve(size: number) {
    generated += size
    if (generated > 8 * 1024 * 1024) throw Error('Wiki 链接较多，试迁移副本过大，请分批导出。')
  }
  function bind(page: Page, content: Note | NoteVersion, current: boolean) {
    const scope = page.row.research_interest_id || ''
    const group = current ? edges.get(page.row.id) : undefined
    const seen = new Set<string>()
    const linked = new Set<string>()
    const link = (title: string) => {
      const name = slug(title)
      const edge = group?.get(name)
      const to = edge ? edge.target : lookup(groups, scope, title)
      if (edge && !seen.has(name)) {
        seen.add(name)
        if (to) mapped += edge.count
        else skipped += edge.count
      }
      reserve(title.length + (to?.length ?? 0) + 48)
      if (to) {
        linked.add(to)
        ;(content.wikiTargets ??= []).push({ title, noteId: to })
      } else {
        unresolved++
        ;(content.ambiguousLinks ??= []).push(title)
      }
    }
    if (content.text.includes('[['))
      for (const title of noteLinks({ id: content.id, modified: 0, text: content.text }).links) link(title)
    // Old compilers also recorded relations separately from the visible body.
    // Append missing relation labels to current pages only.
    const missing: string[] = []
    for (const [name, edge] of group ?? []) {
      if (seen.has(name)) continue
      if (edge.target && linked.has(edge.target)) {
        mapped += edge.count
        continue
      }
      missing.push('[[' + name + ']]')
      link(name)
    }
    if (missing.length) content.text += '\n\n相关页面：' + missing.join('、')
  }
  for (const page of pages.values()) {
    bind(page, page.note, true)
    for (const v of page.note.versions ?? []) bind(page, v, false)
  }
  if (skipped) issues.push(skipped + ' 条 Wiki 关联缺少页面或目标不唯一，未自动绑定。')
  if (unresolved) issues.push(unresolved + ' 处 Wiki 链接保留原文，需手动选择目标。')
  return mapped
}
