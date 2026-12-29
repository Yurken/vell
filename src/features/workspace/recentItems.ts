import {
  currentDraft,
  paperTab,
  recentItemLimit,
  recentKinds,
  type Place,
  type Project,
  type RecentItem,
  type Tab,
} from '../../shared/model'
import { noteTitle } from '../notes/markdown'
import { duplicateRunNames } from '../experiments/runNames'
import type { Hit } from './find'

export function validRecentItems(value: unknown): value is RecentItem[] {
  return (
    Array.isArray(value) &&
    value.length <= recentItemLimit &&
    value.every(
      (item) => item && recentKinds.includes(item.kind) && typeof item.id === 'string' && item.id.trim(),
    ) &&
    new Set(value.map((item) => item.kind + ':' + item.id)).size === value.length
  )
}

function documentAt(tab: Tab, ids: Pick<Place, 'noteId' | 'mindMapId' | 'draftId'>): RecentItem | undefined {
  if (tab.startsWith('pdf:')) return { kind: 'pdf', id: tab.slice(4) }
  if (tab === 'notes' && ids.noteId) return { kind: 'note', id: ids.noteId }
  if (tab === 'mindmap' && ids.mindMapId) return { kind: 'mindmap', id: ids.mindMapId }
  if (tab === 'write' && ids.draftId) return { kind: 'draft', id: ids.draftId }
}

// Older projects only know their navigation history. Never fill the list from library order.
export function recentItems(p: Project): RecentItem[] {
  if (p.recentItems) return p.recentItems
  const items = new Map<string, RecentItem>()
  function add(item?: RecentItem) {
    if (item && items.size < recentItemLimit && resolveItem(p, item)) items.set(item.kind + ':' + item.id, item)
  }
  add(documentAt(p.view, p))
  for (const stack of [p.history?.forward, p.history?.back]) {
    if (!stack) continue
    for (let i = stack.length - 1; i >= 0 && items.size < recentItemLimit; i--) {
      const place = stack[i]
      if (place.runId) add({ kind: 'run', id: place.runId })
      add(documentAt(place.tab, place))
      if (place.split) add({ kind: 'pdf', id: place.split.paperId })
    }
  }
  for (const id of p.recentRunIds ?? []) add({ kind: 'run', id })
  return [...items.values()]
}

export function rememberItem(p: Project, item: RecentItem) {
  const items = recentItems(p)
  const same = (other: RecentItem) => other.kind === item.kind && other.id === item.id
  if (p.recentItems && items[0] && same(items[0])) return
  if (!resolveItem(p, item)) return
  p.recentItems = [item, ...items.filter((other) => !same(other))].slice(0, recentItemLimit)
}

export function rememberDocument(p: Project) {
  const item = documentAt(p.view, p)
  if (item) rememberItem(p, item)
}

// Selecting a record within a tab and saving a clipping do not always navigate.
export function trackRecentChanges(before: Project, p: Project) {
  if (
    p.recentItems &&
    (p.papers.length < before.papers.length ||
      p.notes.length < before.notes.length ||
      (p.mindMaps?.length ?? 0) < (before.mindMaps?.length ?? 0) ||
      p.drafts.length < before.drafts.length ||
      p.runs.length < before.runs.length)
  )
    p.recentItems = p.recentItems.filter((item) => resolveItem(p, item))
  if (p.noteId && p.noteId !== before.noteId && (p.view === 'notes' || p.notes.length > before.notes.length))
    rememberItem(p, { kind: 'note', id: p.noteId })
  if (p.mindMapId && p.mindMapId !== before.mindMapId && p.view === 'mindmap')
    rememberItem(p, { kind: 'mindmap', id: p.mindMapId })
  if (
    p.view === 'write' &&
    (before.draftId !== p.draftId ||
      (before.drafts !== p.drafts && !currentDraft(before).modified && currentDraft(p).modified))
  )
    rememberDocument(p)
}

// Resolve titles and destinations against live records so renames and deletions are immediate.
export function resolveItem(p: Project, { kind, id }: RecentItem): Hit | undefined {
  switch (kind) {
    case 'pdf': {
      const paper = p.papers.find((f) => f.id === id)
      if (paper) return { tab: paperTab(id), title: paper.title.trim() || paper.fileName, category: '文献' }
      break
    }
    case 'note': {
      const note = p.notes.find((n) => n.id === id)
      if (note) return { tab: 'notes', noteId: id, title: noteTitle(note), category: '笔记' }
      break
    }
    case 'mindmap': {
      const map = p.mindMaps?.find((m) => m.id === id)
      if (!map) return
      return {
        tab: 'mindmap',
        mindMapId: id,
        mindNodeId: id === p.mindMapId ? p.mindNodeId : undefined,
        title: map.nodes[0].topic.trim() || '未命名导图',
        category: '思维导图',
      }
    }
    case 'draft': {
      const draft = p.drafts.find((d) => d.id === id)
      if (!draft) return
      // A new project comes with a blank editor, before the user has written anything.
      if (!draft.modified && draft.title === '未命名文稿' && !draft.blocks.some((b) => b.text.trim() || b.image))
        return
      return { tab: 'write', draftId: id, title: draft.title.trim() || '未命名文稿', category: '文稿' }
    }
    case 'run': {
      const run = p.runs.find((r) => r.id === id)
      if (!run) return
      return {
        tab: 'experiments',
        runId: id,
        title: duplicateRunNames(p.runs).get(id) ?? (run.name.trim() || '未命名实验'),
        category: '实验记录',
      }
    }
  }
}
