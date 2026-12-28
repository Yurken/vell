import {
  currentDraft,
  newBlock,
  uid,
  type Project,
  type Source,
  type Run,
  type Draft,
  type Block,
} from '../../shared/model'

export type Insert = {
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
  const block = { ...newBlock(insert.text.trim()), source: insert.source, runId: insert.run?.id }
  p.draftId = d.id
  d.blocks.splice(at + 1, 0, block)
  d.lastInsert = { id: block.id, text: block.text, after }
  d.cursor = { blockId: block.id, offset: block.text.length }
  return true
}
export function undo(d: Draft) {
  const previous = d.lastInsert
  if (
    !previous ||
    d.blocks.length < 2 ||
    !d.blocks.some((b) => b.id === previous.id && b.text === previous.text)
  )
    return
  d.blocks = d.blocks.filter((b) => b.id !== previous.id)
  const target = d.blocks.find((b) => b.id === previous.after) ?? d.blocks.at(-1)!
  d.cursor = { blockId: target.id, offset: target.text.length }
  delete d.lastInsert
}
export function snapshot(d: Draft) {
  d.versions.unshift({ id: uid(), title: d.title, created: Date.now(), blocks: structuredClone(d.blocks) })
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
export const citeKey = (id: string) => 'ref' + id.slice(0, 16)
export function references(p: Project, draft: Draft) {
  const ids = new Set(draft.blocks.flatMap((b) => (b.source ? [b.source.paperId] : [])))
  return Array.from(ids)
    .map((id) => p.papers.find((f) => f.id === id))
    .filter((p) => !!p)
}
export function asBib(p: Project, draft: Draft) {
  return references(p, draft)
    .map((f) => {
      const fields = { title: f.title, author: f.authors, year: f.year, doi: f.doi }
      return (
        '@misc{' +
        citeKey(f.id) +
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
export function asTex(p: Project, draft: Draft) {
  const lines = draft.blocks.map((b) => {
    let text = escapeTex(b.text)
    if (b.section) text = '\\section{' + text + '}'
    if (b.source) text += '\\cite[p.~' + b.source.page + ']{' + citeKey(b.source.paperId) + '}'
    return text
  })
  const refs = references(p, draft)
  if (refs.length) {
    lines.push('\\begin{thebibliography}{' + refs.length + '}')
    for (const f of refs) {
      const meta = [f.authors, f.title, f.year, f.doi ? 'DOI: ' + f.doi : ''].filter(Boolean).join('. ')
      lines.push('\\bibitem{' + citeKey(f.id) + '} ' + escapeTex(meta))
    }
    lines.push('\\end{thebibliography}')
  }
  return [
    '% XeLaTeX',
    '\\documentclass[UTF8]{ctexart}',
    '\\title{' + escapeTex(draft.title) + '}',
    '\\date{}',
    '\\begin{document}',
    '\\maketitle',
    lines.join('\n\n'),
    '\\end{document}',
  ].join('\n')
}
export function asMarkdown(p: Project, draft: Draft) {
  const lines = draft.blocks.map((b) => {
    const title = p.papers.find((f) => f.id === b.source?.paperId)?.title
    return (
      (b.section ? '## ' : '') +
      b.text +
      (b.source ? ' [' + (title || '缺少来源') + '，第 ' + b.source.page + ' 页]' : '')
    )
  })
  return ['# ' + draft.title, ...lines].join('\n\n')
}
