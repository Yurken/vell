import { paperTab, type Project, type Source } from '../../shared/model'
import type { Result } from './continuation'

export function splitTargets(project: Project) {
  const papers = new Map(project.papers.map((f) => [paperTab(f.id), f]))
  const notes = new Map(project.notes.map((n) => [n.id, n.source]))
  const runs = new Map(project.runs.map((r) => [r.id, r.source]))
  return ({ hit, item }: Result) => {
    const paper = papers.get(hit.tab)
    const study = hit.studyId && paper?.studies?.find((s) => s.id === hit.studyId)
    const first =
      (study ? { paperId: study.paperId, page: study.start, quote: '' } : undefined) ??
      hit.source ??
      item?.material.source ??
      (hit.noteId ? notes.get(hit.noteId) : hit.runId ? runs.get(hit.runId) : undefined)
    const anchors: Source[] = first
      ? [first]
      : paper
        ? [{ paperId: paper.id, page: paper.page, quote: '' }]
        : []
    anchors.push(...(item?.extraSources ?? []))
    const seen = new Set<string>()
    return anchors.flatMap((source) => {
      const target = papers.get(paperTab(source.paperId))
      if (!target || source.page < 1 || !Number.isInteger(source.page) || (paper && paper.id !== target.id))
        return []
      const key = JSON.stringify(source)
      if (seen.has(key)) return []
      seen.add(key)
      const label = target.title + ' · 第 ' + source.page + ' 页'
      return [{ source, label: source.quote ? label + ' · ' + source.quote.slice(0, 40) : label }]
    })
  }
}
