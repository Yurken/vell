import type { Project, Note, Block, Draft, Prepare, Source, WebExcerpt } from '../../shared/model'
import { indexNotes } from '../notes/links'
import { changeText } from '../notes/history'
import { noteTitle } from '../notes/markdown'
import { passageRequest } from '../writing/passage'
import type { Hit } from '../workspace/shared'

type Entry = { kind: 'note'; note: Note } | { kind: 'block'; draft: Draft; block: Block; index: number }
export type TextChoice = { entry: Entry; value: string; label: string; group: string; location: string }
export type TextTarget = {
  projectId: string
  id: string
  draftId?: string
  baseline: string
  version: string
  location: string
}

const record = (entry: Entry) => (entry.kind === 'note' ? entry.note : entry.block)
function signature(entry: Entry) {
  if (entry.kind === 'block') return JSON.stringify(entry.block)
  const { text, modified, source, web, wikiTargets, ambiguousLinks } = entry.note
  return JSON.stringify([text, modified, source, web, wikiTargets, ambiguousLinks])
}

export function textChoices(p: Project) {
  const rows: TextChoice[] = []
  const ids = new Set<string>()
  const names = new Map<string, number>()
  function add(entry: Entry, group: string, location: string) {
    const { id, text } = record(entry)
    if (!text.trim()) return
    let value = id
    while (ids.has(value)) value = ':' + value
    ids.add(value)
    const label = (entry.kind === 'note' ? noteTitle(entry.note) : text).slice(0, 50)
    names.set(label, (names.get(label) ?? 0) + 1)
    rows.push({ entry, value, label, group, location })
  }
  p.notes.forEach((note, i) => add({ kind: 'note', note }, '笔记', '笔记 ' + (i + 1)))
  const active = p.drafts.find((d) => d.id === p.draftId)
  const drafts = active ? [active, ...p.drafts.filter((d) => d !== active)] : p.drafts
  drafts.forEach((draft, i) => {
    const group = '文稿 ' + (i + 1) + ' · ' + (draft.title || '未命名文稿')
    draft.blocks.forEach((block, index) =>
      add({ kind: 'block', draft, block, index }, group, group + ' · 第 ' + (index + 1) + ' 段'),
    )
  })
  for (const row of rows) if (names.get(row.label)! > 1) row.label = row.label + ' · ' + row.location
  return rows
}

export function chooseTarget(p: Project, { entry, location }: TextChoice): TextTarget {
  const item = record(entry)
  return {
    projectId: p.id,
    id: item.id,
    draftId: entry.kind === 'block' ? entry.draft.id : undefined,
    baseline: item.text,
    version: signature(entry),
    location,
  }
}

export function resolveTarget(p: Project, target: TextTarget): Entry | undefined {
  if (target.projectId !== p.id) return
  let entry: Entry
  if (target.draftId !== undefined) {
    const draft = p.drafts.find((d) => d.id === target.draftId)
    if (!draft) return
    const index = draft.blocks.findIndex((b) => b.id === target.id)
    if (index === -1) return
    entry = { kind: 'block', draft, index, block: draft.blocks[index] }
  } else {
    const note = p.notes.find((n) => n.id === target.id)
    if (!note) return
    entry = { kind: 'note', note }
  }
  if (signature(entry) === target.version) return entry
}

export function translationInput(
  p: Project,
  target: TextTarget | undefined,
  text: string,
): Parameters<Prepare>[0] | undefined {
  if (!text.trim()) return
  const generic = { prompt: '中英互译，保留学术术语、数据、公式和引文标记。只输出译文。', isolated: true }
  const label = '待翻译文本'
  if (!target || target.baseline !== text) return { ...generic, materials: [{ label, text }] }
  const entry = resolveTarget(p, target)
  if (!entry) return
  if (entry.kind === 'note') {
    const { source, web } = entry.note
    return { ...generic, materials: [{ label, text, source, web }] }
  }
  const { prompt, materials } = passageRequest(entry.draft, entry.block, undefined, '翻译', [])
  return {
    prompt,
    isolated: true,
    materials: [{ ...materials[0], label, extraSources: entry.block.extraSources }],
  }
}

export function copyEvidence(entry?: Entry): { source?: Source; web?: WebExcerpt; extraSources?: Source[] } {
  if (!entry) return {}
  const { source, web } = record(entry)
  return { source, web, extraSources: entry.kind === 'block' ? entry.block.extraSources : undefined }
}

export function updateText(p: Project, target: TextTarget, text: string): Hit | undefined {
  const entry = resolveTarget(p, target)
  if (!entry || !text.trim() || text === target.baseline) return
  if (entry.kind === 'note') {
    changeText(p, entry.note.id, text, indexNotes(p.notes), true)
    return { tab: 'notes', title: target.location, category: '笔记', noteId: entry.note.id }
  }
  const { draft, block } = entry
  const before = structuredClone(block)
  block.text = text
  if (draft.lastInsert?.id === block.id || draft.lastInsert?.batch?.some((item) => item.id === block.id))
    delete draft.lastInsert
  draft.lastRewrite = { before, after: structuredClone(block) }
  draft.cursor = { blockId: block.id, offset: 0 }
  return {
    tab: 'write',
    title: target.location,
    category: '文稿',
    draftId: draft.id,
    passage: { blockId: block.id, offset: 0, length: 0 },
  }
}
