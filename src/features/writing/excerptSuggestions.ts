import { currentDraft, type Block, type Project, type Source } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { citationIssue, replaceCitations } from './citationEdit'
import { exactQuote } from './reviewFindings'
import { numberTerms } from './citationNumbers'

export type Excerpt = { key: string; title: string; source: Source }
export function savedExcerpts(project: Project, block: Block) {
  const titles = new Map(project.papers.map((p) => [p.id, p.title]))
  for (const ref of currentDraft(project).frozenPapers ?? [])
    if (titles.has(ref.id)) titles.set(ref.id, ref.title)
  const excerpts = new Map<string, Excerpt>()
  function add(source?: Source) {
    if (!source || !exactQuote(source) || !titles.has(source.paperId) || citationIssue(block, source)) return
    const key = anchorKey(source)
    const title = (titles.get(source.paperId) || '文献') + ' · 第 ' + source.page + ' 页'
    excerpts.set(key, { key, title, source })
  }
  for (const note of project.notes) {
    add(note.source)
    for (const item of note.premises ?? []) add(item.source)
  }
  for (const paper of project.papers) {
    for (const mark of paper.annotations ?? []) add(mark.source)
    for (const entry of Object.values(paper.evidence ?? {})) add(entry)
  }
  return [...excerpts.values()]
}

function phrases(text: string) {
  const terms = new Set<string>()
  const tokens =
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/\p{Script=Han}{2,}|\p{Script=Latin}{4,}/gu) ?? []
  for (const token of tokens) {
    if (/^\p{Script=Han}/u.test(token) && token.length > 3) {
      for (let i = 0; i < token.length - 2; i++) terms.add(token.slice(i, i + 3))
    } else if (!/^(?:from|that|with|this|were|have|than|into)$/.test(token)) terms.add(token)
  }
  return terms
}

// Rank candidates only by literal overlaps visible to the author. A matching term
// is not an assessment of the paper's claims.
export function relatedExcerpts(text: string, options: Excerpt[]) {
  const numbers = numberTerms(text)
  const terms = phrases(text)
  return options
    .map((entry) => {
      const quote = entry.source.quote
      const matches = [...numberTerms(quote).keys()].flatMap((n) => (numbers.has(n) ? [numbers.get(n)!] : []))
      const words = [...phrases(quote)].filter((term) => terms.has(term))
      return {
        ...entry,
        score: matches.length * 4 + Math.min(words.length, 3),
        match: matches[0] ?? words[0],
      }
    })
    .sort((a, b) => b.score - a.score)
}

export type ReviewTarget = { projectId: string; draftId: string; block: Block }
export function attachExcerpt(project: Project, target: ReviewTarget, choice: Excerpt) {
  if (project.id !== target.projectId || project.draftId !== target.draftId) return false
  const entry = savedExcerpts(project, target.block).find(
    (x) => x.key === choice.key && x.title === choice.title,
  )
  if (!entry) return false
  return replaceCitations(project, currentDraft(project), target.block, [
    ...(target.block.extraSources ?? []),
    entry.source,
  ])
}
