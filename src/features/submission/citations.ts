import {
  blockSources,
  citedPages,
  type Block,
  type Reference,
  type Snapshot,
  type Source,
} from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { webDescription } from '../web/address'

// Never substitute the live library for a missing historical reference.
export function hasFrozenPapers(copy: Snapshot) {
  const ids = new Set(copy.papers?.map((p) => p.id))
  return copy.blocks.every(
    (b) =>
      blockSources(b).every((s) => ids.has(s.paperId)) && (b.referenceIds ?? []).every((id) => ids.has(id)),
  )
}

export function passageSources(block: Block, papers: Map<string, Reference>) {
  const article = block.web && papers.get(block.web.id)
  const web = block.web && {
    ...block.web,
    ...article,
    url: article?.url ?? block.web.url,
    accessed: article?.accessed ?? block.web.accessed,
  }
  const pages = citedPages(block).map((source) => ({ source, paper: papers.get(source.paperId) }))
  const books = (block.referenceIds ?? [])
    .filter((id) => !pages.some(({ source }) => source.paperId === id))
    .map((id) => ({ id, paper: papers.get(id) }))
  return { web, pages, books }
}

// Page labels are unique in the rendered manuscript. Keep other selections on
// that page available to the reader without adding citations to the export.
export function otherSelections(block: Block, source: Source) {
  const seen = new Set([anchorKey(source)])
  return blockSources(block).filter((s) => {
    if (s === source || s.paperId !== source.paperId || s.page !== source.page) return false
    const key = anchorKey(s)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function submittedContent(copy: Snapshot) {
  const papers = new Map(copy.papers?.map((p) => [p.id, p]))
  const runs = new Map(copy.runs?.map((r) => [r.id, r]))
  const references = [...papers.values()].map((p) =>
    [
      p.authors,
      p.title,
      p.venue,
      p.year,
      p.doi && 'DOI ' + p.doi,
      p.url,
      p.accessed && '访问日期 ' + p.accessed,
    ]
      .filter(Boolean)
      .join('. '),
  )
  const paragraphs = copy.blocks.map((block) => ({
    block,
    ...passageSources(block, papers),
    paper: block.source && papers.get(block.source.paperId),
    run: block.runId ? runs.get(block.runId) : undefined,
    related: block.runIds?.map((id) => runs.get(id)).filter((r) => !!r) ?? [],
  }))
  return { paragraphs, references }
}

export function submittedMarkdown(copy: Snapshot, figures?: Map<number, string>) {
  const { paragraphs, references } = submittedContent(copy)
  const lines = ['# ' + copy.title]
  for (const [index, { block, web, pages, books, run: single, related }] of paragraphs.entries()) {
    const image = figures?.get(index)
    if (image) lines.push('![插图](' + image + ')')
    const sources = [
      ...(web ? [webDescription(web)] : []),
      ...pages.map(({ source, paper }) => (paper?.title || '原文') + '，第 ' + source.page + ' 页'),
      ...books.map(({ paper }) => paper?.title || '缺少书目'),
    ]
    lines.push(
      (block.section ? '## ' : '') + block.text + sources.map((label) => ' [' + label + ']').join(''),
    )
    for (const run of single ? [single, ...related] : related) {
      lines.push('> 实验 · ' + run.name)
      if (run.result && run.result !== block.text) lines.push('> ' + run.result.replaceAll('\n', '\n> '))
    }
  }
  if (references.length) lines.push('## 参考文献', ...references)
  return lines.join('\n\n')
}
