import type { Project, Source } from '../../shared/model'
import type { Args } from '../mcp/access'
import { noteTitle } from '../notes/markdown'

// Both callers run the shared writer on a preview first. Resolve existing
// numbers against the original, before a removal renumbers the remaining rows.
export function premiseReview(p: Project, args: Args) {
  const note = p.notes.find((n) => n.id === args.noteId)!
  const claim = note.source!
  const old = note.premises?.[Number(args.premiseNumber) - 1]
  const source = old?.source ?? (args.source as Source)
  const fields: [string, string][] = [
    ['笔记', noteTitle(note)],
    ['文献', p.papers.find((f) => f.id === claim.paperId)?.title ?? '原文已移除'],
    ['主张 · 第 ' + claim.page + ' 页', claim.quote],
    ['前提 · 第 ' + source.page + ' 页', source.quote],
  ]
  if (old?.scope) fields.push(['原适用范围', old.scope])
  if (args.scope !== undefined) fields.push(['适用范围', String(args.scope).trim() || '清空'])
  const remove = args.action === 'remove'
  return {
    fields,
    description: remove ? '仅解除这段前提与笔记的关联。' : '将前提与主张分别保留在同一条笔记中。',
    button: remove ? '解除关联' : args.action === 'edit' ? '保存' : '关联前提',
  }
}
