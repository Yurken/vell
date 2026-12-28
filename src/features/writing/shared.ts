import {
  currentDraft,
  newBlock,
  uid,
  newDraft,
  type Snapshot,
  type Project,
  type Source,
  type Run,
  type Draft,
  type Block,
} from '../../shared/model'

import { citationKeys, citeKey } from '../library/keys'

export type Insert = {
  figure?: boolean
  text: string
  source?: Source
  run?: Run
  proposalId?: string
  draftId?: string
  target?: string
  baseline?: string
  reviewedText?: string
}

export function applyInsert(p: Project, insert: Insert, after: string): boolean {
  const d = insert.draftId ? p.drafts.find((d) => d.id === insert.draftId) : currentDraft(p)
  if (!d) return false
  const at = d.blocks.findIndex((b) => b.id === after)
  if (at < 0 || !insert.text.trim()) return false
  if (insert.source && !p.papers.some((f) => f.id === insert.source?.paperId)) return false
  if (insert.proposalId) {
    const proposal = p.messages.find((m) => m.proposal?.id === insert.proposalId)?.proposal
    if (!proposal || proposal.status !== 'pending') return false
    const stale =
      proposal.draftId !== d.id || proposal.target !== after || proposal.baseline !== d.blocks[at].text
    if (stale && insert.reviewedText !== d.blocks[at].text) return false
    proposal.status = 'applied'
  }
  const block = {
    ...newBlock(insert.text.trim()),
    figure: !!insert.source?.rect && insert.figure,
    source: insert.source,
    runId: insert.run?.id,
  }
  p.draftId = d.id
  const replaced = takePlaceholder(d)
  d.blocks.splice(replaced ? 0 : at + 1, 0, block)
  d.lastInsert = { id: block.id, text: block.text, after, replaced }
  d.cursor = { blockId: block.id, offset: block.text.length }
  return true
}
export function undo(d: Draft) {
  const previous = d.lastInsert
  if (!previous) return
  const batch = previous.batch?.length ? previous.batch : [previous]
  if (batch.some((item) => !d.blocks.some((b) => b.id === item.id && b.text === item.text))) return
  const ids = new Set(batch.map((item) => item.id))
  d.blocks = d.blocks.filter((b) => !ids.has(b.id))
  if (previous.replaced) d.blocks.unshift(previous.replaced)
  if (!d.blocks.length) d.blocks = [newBlock()]
  const target = d.blocks.find((b) => b.id === previous.after) ?? d.blocks.at(-1)!
  d.cursor = { blockId: target.id, offset: target.text.length }
  delete d.lastInsert
}
export function takePlaceholder(d: Draft) {
  const [first] = d.blocks
  if (
    d.blocks.length === 1 &&
    first.text === '' &&
    !first.section &&
    !first.runId &&
    !first.runIds?.length &&
    !first.source
  )
    return d.blocks.pop()
}

type Inventory = Pick<Project, 'papers' | 'runs'>
export function currentContent(d: Draft, project: Inventory) {
  const used = new Set(d.blocks.flatMap((b) => [...(b.runId ? [b.runId] : []), ...(b.runIds ?? [])]))
  return {
    title: d.title,
    blocks: d.blocks,
    papers: references(project, d).map(({ id, title, authors, year, doi, bibKey, venue }) => ({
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
export function references(p: Pick<Project, 'papers'>, draft: Draft) {
  const ids = new Set(draft.blocks.flatMap((b) => (b.source ? [b.source.paperId] : [])))
  return Array.from(ids)
    .map((id) => draft.frozenPapers?.find((f) => f.id === id) ?? p.papers.find((f) => f.id === id))
    .filter((p) => !!p)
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
export function asTex(p: Project, draft: Draft, figures?: Map<number, string>) {
  const refs = references(p, draft)
  const keys = citationKeys(refs)
  const lines = draft.blocks.map((b, i) => {
    let text = escapeTex(b.text)
    if (figures?.has(i))
      text =
        '\\begin{center}\\includegraphics[width=0.88\\linewidth,height=0.42\\textheight,keepaspectratio]{' +
        figures.get(i) +
        '}\\end{center}\n' +
        text
    if (b.section) text = '\\section{' + text + '}'
    if (b.source)
      text +=
        '\\cite[p.~' + b.source.page + ']{' + (keys.get(b.source.paperId) ?? citeKey(b.source.paperId)) + '}'
    return text
  })
  if (refs.length) {
    lines.push('\\begin{thebibliography}{' + refs.length + '}')
    for (const f of refs) {
      const meta = [f.authors, f.title, f.venue, f.year, f.doi ? 'DOI: ' + f.doi : '']
        .filter(Boolean)
        .join('. ')
      lines.push('\\bibitem{' + keys.get(f.id) + '} ' + escapeTex(meta))
    }
    lines.push('\\end{thebibliography}')
  }
  return [
    '% XeLaTeX',
    '\\documentclass[UTF8]{ctexart}',
    ...(figures?.size ? ['\\usepackage{graphicx}'] : []),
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
    const title = b.source && bibliography.get(b.source.paperId)
    return (
      (figures?.has(i) ? '![插图](' + figures.get(i) + ')\n\n' : '') +
      (b.section ? '## ' : '') +
      b.text +
      (b.source ? ' [' + (title || '缺少来源') + '，第 ' + b.source.page + ' 页]' : '')
    )
  })
  return ['# ' + draft.title, ...lines].join('\n\n')
}
