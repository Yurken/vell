import { linkForHit } from '../annotations/trace'
import { noteContext, premiseSources } from '../notes/premises'
import { hasResult } from '../experiments/comparisonData'
import type { AssistantMaterial, Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import type { InsertItem } from '../writing/shared'
import type { Passage } from './corpus'
import { annotationLookup, literalPattern } from './annotationSearch'

export function passageLabel(label: string, text: string) {
  const prefix = '笔记 · '
  return label.startsWith(prefix) && text.startsWith(label.slice(prefix.length)) ? '笔记' : label
}

export function materialForQuestion(project: Project, item: Passage): AssistantMaterial {
  const { material, hit, id, literal, web, extraSources } = item
  return {
    ...material,
    web,
    extraSources,
    runId: hit.runId,
    searchOrigin: { projectId: project.id, id, literal, hit: { ...hit, title: '' } },
  }
}

export function insertItem({ material, hit, web, extraSources, id }: Passage): InsertItem {
  return {
    web,
    text: material.text,
    label: material.label,
    source: material.source,
    ...(hit.annotationId ? { figure: false, annotation: linkForHit(hit, material.text, id) } : {}),
    extraSources,
    noteId: hit.noteId,
    runId: hit.runId,
  }
}

// A literal match in a log or configuration can be opened, but its private content is never added here.
export function literalPassages(
  project: Project,
  hits: Hit[],
  query: string,
): { hit: Hit; item?: Passage }[] {
  const q = query.trim().toLowerCase()
  if (!q) return hits.map((hit) => ({ hit }))
  const resolve = literalResolver(project)
  return hits.map((hit) => ({ hit, item: resolve(hit, hit.annotationId ? query : q) }))
}

export function literalResolver(project: Project) {
  let lookup: ReturnType<typeof annotationLookup> | undefined
  let records: ReturnType<typeof recordResolver> | undefined
  let pattern: RegExp | undefined
  let previous: string | undefined
  return (hit: Hit, q?: string): Passage | undefined => {
    if (hit.attachmentId) return
    if (hit.annotationId || hit.annotationField) {
      lookup ??= annotationLookup(project.papers)
      const row = lookup(hit)
      if (!row) return
      if (q && previous !== q) {
        previous = q
        pattern = literalPattern(q)
      }
      if (q && !pattern?.test(row.title)) return
      return {
        literal: true,
        id: row.id,
        hit: { ...row.hit, title: hit.title },
        material: { text: row.title, label: row.hit.category, source: row.hit.source },
      }
    }
    records ??= recordResolver(project)
    return records(hit, q)
  }
}

function recordResolver(project: Project) {
  const notes = new Map(project.notes.map((n) => [n.id, n]))
  const runs = new Map(project.runs.map((r) => [r.id, r]))
  const plans = new Map(project.plans?.map((item) => [item.id, item.versions[0]]))
  const drafts = new Map(project.drafts.map((d) => [d.id, new Map(d.blocks.map((b) => [b.id, b]))]))
  return (hit: Hit, q?: string): Passage | undefined => {
    const note = hit.noteId && notes.get(hit.noteId)
    const run = hit.runId && runs.get(hit.runId)
    const plan = hit.planId && plans.get(hit.planId)
    const block = hit.draftId && hit.passage && drafts.get(hit.draftId)?.get(hit.passage.blockId)
    const entry = note || run || block
    const text =
      (note && noteContext(note)) ||
      (run && hasResult(run) && run.result) ||
      (block && block.text) ||
      (plan && plan.text)
    const kind = note ? '笔记' : run ? '实验' : block ? '文稿' : '计划'
    const location = block ? hit.draftId + ':' + block.id : entry ? entry.id : hit.planId
    const title = note && note.title?.trim()
    if (!location || !text || (q && !title?.toLowerCase().includes(q) && !text.toLowerCase().includes(q)))
      return
    const label = kind + ' · ' + (run ? run.name : block ? hit.category : (title || text).slice(0, 38))
    return {
      literal: true,
      extraSources: note
        ? premiseSources(note)
        : block
          ? block.extraSources
          : plan
            ? plan.sources.map((x) => x.source)
            : undefined,
      web: note ? note.web : block ? block.web : undefined,
      id: kind + ':' + location,
      hit,
      material: { text, label, source: entry ? entry.source : undefined },
    }
  }
}
