import {
  citedPages,
  currentDraft,
  newBlock,
  uid,
  newDraft,
  type Reference,
  type WebExcerpt,
  type Snapshot,
  type Project,
  type Source,
  type Run,
  type Draft,
  type Block,
} from '../../shared/model'

import { replaceCitations } from './citationEdit'
import { referenceText, webDescription } from '../web/address'
import { citationKeys, citeKey } from '../library/keys'

export type InsertItem = {
  text: string
  web?: WebExcerpt
  source?: Source
  noteId?: string
  runId?: string
  figure?: boolean
  label?: string
}
export type Insert = {
  attachTo?: Block
  web?: WebExcerpt
  noteId?: string
  items?: InsertItem[]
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

export function readyForDraft(p: Project, items: InsertItem[]) {
  return (
    items.length > 0 &&
    items.every(
      (item) =>
        item.text.trim() &&
        (!item.source || p.papers.some((f) => f.id === item.source?.paperId)) &&
        (!item.noteId || p.notes.some((n) => n.id === item.noteId)) &&
        (!item.runId || p.runs.some((r) => r.id === item.runId)),
    )
  )
}
export function applyInsert(p: Project, insert: Insert, after: string): boolean {
  const d = insert.draftId ? p.drafts.find((d) => d.id === insert.draftId) : currentDraft(p)
  if (!d) return false
  const at = d.blocks.findIndex((b) => b.id === after)
  if (insert.attachTo) {
    const anchor = insert.source
    if (
      !anchor ||
      insert.items ||
      insert.proposalId ||
      insert.attachTo.id !== after ||
      !p.papers.some((f) => f.id === anchor.paperId)
    )
      return false
    return replaceCitations(p, d, insert.attachTo, [...(insert.attachTo.extraSources ?? []), anchor])
  }
  const items = insert.items ?? [{ ...insert, runId: insert.run?.id }]
  if (at < 0 || !readyForDraft(p, items) || (insert.proposalId && insert.items)) return false
  if (insert.proposalId) {
    const proposal = p.messages.find((m) => m.proposal?.id === insert.proposalId)?.proposal
    if (!proposal || proposal.status !== 'pending') return false
    const stale =
      proposal.draftId !== d.id || proposal.target !== after || proposal.baseline !== d.blocks[at].text
    if (stale && insert.reviewedText !== d.blocks[at].text) return false
    proposal.status = 'applied'
  }
  const blocks = items.map(({ text, source, runId, noteId, figure, web }) => ({
    web: !source
      ? structuredClone(web ?? (noteId ? p.notes.find((n) => n.id === noteId)?.web : undefined))
      : undefined,
    ...newBlock(text.trim()),
    source: source && structuredClone(source),
    runId,
    noteId,
    figure: !!(source?.rect && !source.textRegion && figure),
  }))
  p.draftId = d.id
  const replaced = takePlaceholder(d)
  d.blocks.splice(replaced ? 0 : at + 1, 0, ...blocks)
  const batch = blocks.map(({ id, text }) => ({ id, text }))
  const last = batch.at(-1)!
  d.lastInsert = { ...last, after, replaced, batch: batch.length > 1 ? batch : undefined }
  d.cursor = { blockId: last.id, offset: last.text.length }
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
    !first.noteId &&
    !first.runId &&
    !first.runIds?.length &&
    !first.web &&
    !first.extraSources?.length &&
    !first.source
  )
    return d.blocks.pop()
}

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
  const frozen = new Map(draft.frozenPapers?.map((f) => [f.id, f]))
  const files = new Map(p.papers.map((f) => [f.id, f]))
  for (const item of p.removedPapers ?? []) files.set(item.paper.id, item.paper)
  const refs = new Map<string, Reference>()
  for (const b of draft.blocks) {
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
    const cites = citedPages(b)
      .map((s) => ' [' + (bibliography.get(s.paperId) || '缺少来源') + '，第 ' + s.page + ' 页]')
      .join('')
    return (
      (figures?.has(i) ? '![插图](' + figures.get(i) + ')\n\n' : '') +
      (b.section ? '## ' : '') +
      b.text +
      (b.web ? ' [' + webDescription(b.web) + ']' : '') +
      cites
    )
  })
  return ['# ' + draft.title, ...lines].join('\n\n')
}
