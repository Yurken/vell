import { hasResult } from '../experiments/comparisonData'
import type { Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { InsertItem } from '../writing/shared'
import type { Passage } from './corpus'

export function insertItem({ material, hit, web }: Passage): InsertItem {
  return {
    web,
    text: material.text,
    label: material.label,
    source: material.source,
    noteId: hit.noteId,
    runId: hit.runId,
  }
}

// A literal match in a log or configuration can be opened, but its private content is never added here.
export function literalPassages(project: Project, hits: Hit[], query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return hits.map((hit) => ({ hit }))
  const notes = new Map(project.notes.map((n) => [n.id, n]))
  const runs = new Map(project.runs.map((r) => [r.id, r]))
  const drafts = new Map(project.drafts.map((d) => [d.id, new Map(d.blocks.map((b) => [b.id, b]))]))
  return hits.map((hit) => {
    const note = hit.noteId && notes.get(hit.noteId)
    const run = hit.runId && runs.get(hit.runId)
    const block = hit.draftId && hit.passage && drafts.get(hit.draftId)?.get(hit.passage.blockId)
    const entry = note || run || block
    const text =
      (note && note.text) ||
      (run && hasResult(run) && run.result) ||
      (block && block.text) ||
      (hit.planId && hit.title)
    const kind = note ? '笔记' : run ? '实验' : block ? '文稿' : '计划'
    const location = entry ? entry.id : hit.planId
    if (!location || !text || !text.toLowerCase().includes(q)) return { hit }
    const label = kind + ' · ' + (run ? run.name : block ? hit.category : text.slice(0, 38))
    const item: Passage = {
      web: note ? note.web : block ? block.web : undefined,
      id: kind + ':' + location,
      hit,
      material: { text, label, source: entry ? entry.source : undefined },
    }
    return { hit, item }
  })
}
