import { paperTab, type Project, type Source } from '../../shared/model'
import { annotationPassages, localTexPassages, projectPassages, type Passage } from './corpus'
import { annotationLookup } from './annotationSearch'
import { literalResolver } from './transfer'

function matches(a: Passage, b: Passage) {
  const value = (item: Passage) => [
    item.id,
    item.material.text,
    item.material.source,
    item.extraSources,
    item.web,
    item.hit.passage,
    item.hit.texMatch && [item.hit.tab, item.hit.draftId, item.hit.texMatch],
    item.hit.review,
    item.hit.matrixCell,
    item.hit.annotationId,
    item.hit.annotationField,
    item.hit.annotationId && [item.hit.tab, item.hit.source],
  ]
  return JSON.stringify(value(a)) === JSON.stringify(value(b))
}

function isPage(item: Passage) {
  const anchor = item.material.source
  return !!anchor && item.id.startsWith(anchor.paperId + ':' + anchor.page + ':')
}

export function resolvePassages(project: Project) {
  const papers = new Map(project.papers.map((p) => [p.id, p]))
  const valid = (s: Source) => papers.has(s.paperId) && Number.isInteger(s.page) && s.page > 0
  let corpus: Map<string, Passage> | undefined
  let tex: Map<string, Passage> | undefined
  let literal: ReturnType<typeof literalResolver> | undefined
  let lookup: ReturnType<typeof annotationLookup> | undefined
  const fragments = new Map<string, Map<string, Passage>>()
  function resolve(item: Passage): Passage | undefined {
    const source = item.material.source
    if ((source && !valid(source)) || item.extraSources?.some((s) => !valid(s))) return
    if (source && isPage(item)) {
      if (item.hit.annotationId || item.hit.annotationField) return
      // Paper IDs are the hashes of immutable PDF bytes. A keyword hit is a
      // smaller anchor inside the same page as its material, not the entire text.
      const at = item.hit.source
      if (
        !at ||
        at.paperId !== source.paperId ||
        at.page !== source.page ||
        item.hit.tab !== paperTab(source.paperId) ||
        item.material.text !== source.quote ||
        at.start === undefined ||
        at.end === undefined ||
        source.start === undefined ||
        source.end === undefined ||
        source.start < 0 ||
        item.id !== source.paperId + ':' + source.page + ':' + source.start ||
        !at.quote ||
        !source.quote.includes(at.quote) ||
        at.start < source.start ||
        at.end > source.end ||
        at.start >= at.end
      )
        return
      const label = papers.get(source.paperId)!.title + ' · 第 ' + source.page + ' 页'
      return { ...item, material: { ...item.material, label }, hit: { ...item.hit, category: label } }
    }
    let next: Passage | undefined
    if (item.hit.texMatch) {
      // TeX source can restore a local search position, never a task attachment.
      if (item.material.searchOrigin || item.literal) return
      tex ??= new Map(localTexPassages(project, 'write').map((candidate) => [candidate.id, candidate]))
      next = tex.get(item.id)
    } else if (item.literal) {
      literal ??= literalResolver(project)
      next = literal(item.hit)
    } else if (item.hit.annotationId || item.hit.annotationField) {
      // A single-paper selection should not rebuild the full project corpus.
      lookup ??= annotationLookup(project.papers)
      const row = lookup(item.hit)
      if (!row) return
      let parts = fragments.get(row.id)
      if (!parts) {
        parts = new Map(annotationPassages(row).map((part) => [part.id, part]))
        fragments.set(row.id, parts)
      }
      next = parts.get(item.id)
    } else {
      corpus ??= new Map(projectPassages(project, 'all').map((candidate) => [candidate.id, candidate]))
      next = corpus.get(item.id)
    }
    return next && matches(item, next) ? next : undefined
  }
  return resolve
}
