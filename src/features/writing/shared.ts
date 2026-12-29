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
import { referenceText, webDescription } from '../web/address'
import { citationKeys, citeKey } from '../library/keys'

type Inventory = Pick<Project, 'papers' | 'runs' | 'removedPapers'>
export function currentContent(d: Draft, project: Inventory) {
  const used = new Set(d.blocks.flatMap((b) => [...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])]))
  return {
    title: d.title,
    blocks: d.blocks,
    papers: references(project, d).map(({ id, title, authors, year, doi, bibKey, venue, url, accessed }) => ({
      url,
      accessed,
      venue,
      bibKey,
      id,
      title,
      authors,
      year,
      doi,
    })),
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
    : { id: uid(), title: d.title, created: Date.now(), blocks: structuredClone(d.blocks) }
  d.versions.unshift({ ...version, memo: d.memo })
}
export function restoreDraft(v: Snapshot) {
  const d = newDraft(v.title + ' · 恢复副本')
  d.blocks = structuredClone(v.blocks)
  d.memo = v.memo
  d.frozenPapers = structuredClone(v.papers)
  d.frozenRuns = structuredClone(v.runs)
  return d
}

export function setBlockText(b: Block, text: string) {
  b.text = text
}

export const escapeTex = (s: string) =>
  s.replace(
    /[\\%$&#{}_~^]/g,
    (ch) =>
      ({
        '\\': '\\textbackslash{}',
        '~': '\\textasciitilde{}',
        '^': '\\textasciicircum{}',
      })[ch] ?? '\\' + ch,
  )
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
  }
  return Array.from(refs.values())
}
export function asBib(p: Project, draft: Draft) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  return refs
    .map((f) => {
      const fields = {
        title: f.title,
        author: f.authors,
        howpublished: f.venue ?? '',
        year: f.year,
        doi: f.doi,
        url: f.url ?? '',
        urldate: f.accessed ?? '',
      }
      return (
        '@misc{' +
        keys.get(f.id) +
        ',\n' +
        Object.entries(fields)
          .filter(([, v]) => v.trim())
          .map(([k, v]) => '  ' + k + ' = {' + escapeTex(v) + '}')
          .join(',\n') +
        '\n}'
      )
    })
    .join('\n\n')
}
export const figurePath = (block: number, draft = 0) => 'figures/' + (draft + 1) + '-' + (block + 1) + '.png'

function figureLink(b: Block, index: number, figures?: Map<number, string>) {
  if (!b.figure && !b.image) return
  // The source viewer uses the same stable relative filenames as the TeX package.
  if (!figures) return figurePath(index)
  const link = figures.get(index)
  if (!link) throw Error('第 ' + (index + 1) + ' 段插图未能生成，请检查原件。')
  return link
}
export function asTex(p: Project, draft: Draft, figures?: Map<number, string>) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  const lines = draft.blocks.map((b, i) => {
    let text = escapeTex(b.text)
    const image = figureLink(b, i, figures)
    if (image)
      text =
        '\\begin{center}\\includegraphics[width=0.88\\linewidth,height=0.42\\textheight,keepaspectratio]{' +
        image +
        '}\\end{center}\n' +
        text
    if (b.section) text = '\\section{' + text + '}'
    if (b.web) text += '\\cite{' + keys.get(b.web.id) + '}'
    for (const source of citedPages(b))
      text += '\\cite[p.~' + source.page + ']{' + (keys.get(source.paperId) ?? citeKey(source.paperId)) + '}'
    return text
  })
  if (refs.length) {
    lines.push('\\begin{thebibliography}{' + refs.length + '}')
    for (const f of refs) {
      const meta = referenceText(f)
      lines.push('\\bibitem{' + keys.get(f.id) + '} ' + escapeTex(meta))
    }
    lines.push('\\end{thebibliography}')
  }
  return [
    '% XeLaTeX',
    '\\documentclass[UTF8]{ctexart}',
    ...(draft.blocks.some((b) => b.figure || b.image) ? ['\\usepackage{graphicx}'] : []),
    '\\title{' + escapeTex(draft.title) + '}',
    '\\date{}',
    '\\begin{document}',
    '\\maketitle',
    lines.join('\n\n'),
    '\\end{document}',
  ].join('\n')
}
export function asMarkdown(p: Project, draft: Draft, figures?: Map<number, string>) {
  const bibliography = new Map(references(p, draft).map((f) => [f.id, f.title]))
  const lines = draft.blocks.map((b, i) => {
    const image = figureLink(b, i, figures)
    const cites = citedPages(b)
      .map((s) => ' [' + (bibliography.get(s.paperId) || '缺少来源') + '，第 ' + s.page + ' 页]')
      .join('')
    return (
      (image ? '![插图](' + image + ')\n\n' : '') +
      (b.section ? '## ' : '') +
      b.text +
      (b.web ? ' [' + webDescription(b.web) + ']' : '') +
      cites
    )
  })
  return ['# ' + draft.title, ...lines].join('\n\n')
}
