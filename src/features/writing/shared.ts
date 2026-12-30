import {
  citedPages,
  uid,
  newDraft,
  type Reference,
  type Snapshot,
  type Project,
  type Draft,
  type Block,
} from '../../shared/model'

export { applyInsert, undo, readyForDraft, takePlaceholder, type Insert, type InsertItem } from './insert'
import { webDescription } from '../web/address'
import { copyBib } from '../library/bibMetadata'

type Inventory = Pick<Project, 'papers' | 'runs' | 'removedPapers'>
export function currentContent(d: Draft, project: Inventory) {
  const used = new Set(d.blocks.flatMap((b) => [...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])]))
  return {
    title: d.title,
    ...(d.tex && { tex: { ...d.tex } }),
    ...(d.texProject && { texProject: structuredClone(d.texProject) }),
    blocks: d.blocks,
    papers: references(project, d).map(
      ({ id, title, authors, year, doi, bibKey, bib, venue, url, accessed }) => ({
        url,
        accessed,
        venue,
        bibKey,
        bib: copyBib(bib),
        id,
        title,
        authors,
        year,
        doi,
      }),
    ),
    runs: Array.from(used)
      .map((id) => d.frozenRuns?.find((run) => run.id === id) ?? project.runs.find((run) => run.id === id))
      .filter((run) => !!run)
      .map(({ id, name, result, source }) => ({
        id,
        name,
        result,
        ...(source && { source: structuredClone(source) }),
      })),
  }
}
export function makeSnapshot(d: Draft, project: Inventory): Snapshot {
  const content = currentContent(d, project)
  return { id: uid(), created: Date.now(), ...content, blocks: structuredClone(content.blocks) }
}
export function snapshot(d: Draft, project?: Inventory) {
  const version = project
    ? makeSnapshot(d, project)
    : {
        id: uid(),
        title: d.title,
        created: Date.now(),
        blocks: structuredClone(d.blocks),
        tex: d.tex && { ...d.tex },
        texProject: structuredClone(d.texProject),
      }
  d.versions.unshift({ ...version, memo: d.memo })
}
export function restoreDraft(v: Snapshot) {
  const d = newDraft(v.title + ' · 恢复副本')
  d.blocks = structuredClone(v.blocks)
  if (v.tex) d.tex = { ...v.tex }
  if (v.texProject) d.texProject = structuredClone(v.texProject)
  d.memo = v.memo
  d.frozenPapers = structuredClone(v.papers)
  d.frozenRuns = structuredClone(v.runs)
  return d
}

export function setBlockText(b: Block, text: string) {
  b.text = text
}

export function references(p: Pick<Project, 'papers' | 'removedPapers'>, draft: Draft) {
  return orderedReferences(draft.blocks, referenceIndex(p, draft.frozenPapers))
}

export function referenceIndex(p: Pick<Project, 'papers' | 'removedPapers'>, saved: Draft['frozenPapers']) {
  const frozen = new Map(saved?.map((f) => [f.id, f]))
  const files = new Map(p.papers.map((f) => [f.id, f]))
  for (const item of p.removedPapers ?? []) files.set(item.paper.id, item.paper)
  return { frozen, files }
}

export function orderedReferences(blocks: Block[], { frozen, files }: ReturnType<typeof referenceIndex>) {
  const refs = new Map<string, Reference>()
  for (const b of blocks) {
    if (b.web && !refs.has(b.web.id)) {
      const { id, title, authors, year, doi, url, accessed } = b.web
      refs.set(id, frozen.get(id) ?? { id, title, authors, year, doi, url, accessed })
    }
    for (const { paperId: id } of citedPages(b)) {
      const f = frozen.get(id) ?? files.get(id)
      if (f) refs.set(id, f)
    }
    for (const id of b.referenceIds ?? []) {
      const f = frozen.get(id) ?? files.get(id)
      if (f) refs.set(id, f)
    }
  }
  return Array.from(refs.values())
}
export const figurePath = (block: number, draft = 0) => 'figures/' + (draft + 1) + '-' + (block + 1) + '.png'

export function figureLink(b: Block, index: number, figures?: Map<number, string>) {
  if (!b.figure && !b.image) return
  // The source viewer uses the same stable relative filenames as the TeX package.
  if (!figures) return figurePath(index)
  const link = figures.get(index)
  if (!link) throw Error('第 ' + (index + 1) + ' 段插图未能生成，请检查原件。')
  return link
}
export function asMarkdown(p: Project, draft: Draft, figures?: Map<number, string>) {
  const bibliography = new Map(references(p, draft).map((f) => [f.id, f.title]))
  const lines = draft.blocks.map((b, i) => {
    const image = figureLink(b, i, figures)
    const pages = citedPages(b)
    const books = (b.referenceIds ?? [])
      .filter((id) => !pages.some((s) => s.paperId === id))
      .map((id) => ' [' + (bibliography.get(id) || '缺少书目') + ']')
      .join('')
    const cites = pages
      .map((s) => ' [' + (bibliography.get(s.paperId) || '缺少来源') + '，第 ' + s.page + ' 页]')
      .join('')
    return (
      (image ? '![插图](' + image + ')\n\n' : '') +
      (b.section ? '## ' : '') +
      b.text +
      (b.web ? ' [' + webDescription(b.web) + ']' : '') +
      cites +
      books
    )
  })
  return ['# ' + draft.title, ...lines].join('\n\n')
}
