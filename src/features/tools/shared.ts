import { currentDraft, type Draft, type Project, type Source } from '../../shared/model'
import { citationPages } from './citationFindings'
import { references } from '../writing/shared'
import { firstNumber } from '../writing/citationNumbers'
import { blockPreview, hasFigure } from '../writing/figureRules'
import type { Hit } from '../workspace/shared'

type Span = { offset: number; length: number }

export function findingHit(
  draft: Draft,
  index: number,
  category: string,
  range?: Span,
  label = '',
  citation?: Pick<Source, 'paperId' | 'page'>,
): Hit {
  const block = draft.blocks[index]
  const offset = range?.offset ?? 0
  const start = Math.max(0, offset - 18)
  const excerpt = blockPreview(block, 64, start)
  return {
    title: '第 ' + (index + 1) + ' 段 · ' + label + excerpt,
    category,
    tab: 'write',
    draftId: draft.id,
    passage: { blockId: block.id, offset, length: range?.length ?? 0, ...(citation && { citation }) },
  }
}

export function diagnose(p: Project, draft: Draft = currentDraft(p)) {
  return draftIssues(draft, p, true)
}

// With no live project, use only the frozen submission inventory.
export function draftIssues(draft: Draft, p?: Project, quickNumbers = false) {
  const issues: Hit[] = []
  const papers = new Map((p ? references(p, draft) : (draft.frozenPapers ?? [])).map((f) => [f.id, f]))
  const available = new Set(p?.papers.map((f) => f.id))
  const removed = new Set(p?.removedPapers?.map((item) => item.paper.id))
  let runs: Set<string> | undefined
  function missingRun(id: string) {
    if (!runs) {
      runs = new Set(draft.frozenRuns?.map((r) => r.id))
      if (p) for (const r of p.runs) runs.add(r.id)
    }
    return !runs.has(id)
  }
  for (const [i, b] of draft.blocks.entries()) {
    const pages = citationPages(b)
    const report = (category: string, range?: Span) => {
      issues.push(findingHit(draft, i, category, range))
    }
    if (!b.text.trim()) report(hasFigure(b) ? '缺少图题' : '空白段落')
    const marker = /\b(?:TODO|FIXME|TBD)\b|待补|待核对/u.exec(b.text)
    if (marker) report('待补内容', { offset: marker.index, length: marker[0].length })
    if (
      quickNumbers &&
      !b.web &&
      !pages.length &&
      !b.runId &&
      !b.runIds?.length &&
      !b.metricSummary &&
      !b.section &&
      /\p{Number}/u.test(b.text)
    ) {
      const number = firstNumber(b.text)
      if (number) report('数字未关联来源', number)
    }
    for (const [index, { citation, onlyPage, noQuote, invalidPage }] of pages.entries()) {
      const { paperId, page } = citation
      const paper = papers.get(paperId)
      const label =
        (pages.length > 1 ? '引用 ' + (index + 1) + ' · ' : '') +
        (paper?.title?.trim() || '文献') +
        ' · 第 ' +
        page +
        ' 页 · '
      const warn = (category: string) =>
        issues.push(findingHit(draft, i, category, undefined, label, citation))
      if (p && !available.has(paperId)) warn(removed.has(paperId) ? '原文已移除' : '原文缺失')
      if (paper && (!paper.title?.trim() || !paper.authors?.trim() || !paper.year?.trim()))
        warn('书目信息不全')
      if (!p && !paper) warn('未留存书目')
      if (onlyPage) warn('仅有页码')
      if (noQuote) warn('选区无原句')
      if (invalidPage) warn('页码待核对')
    }
    if ((b.runId && missingRun(b.runId)) || b.runIds?.some(missingRun)) report('实验记录缺失')
  }
  return issues
}
export { cleanMarkdown } from './cleanMarkdown'
export function safeName(value: string) {
  return (
    value
      .replace(/[\\<>:"/|?*]/g, '-')
      .replace(/\p{Cc}/gu, '-')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 64) || '未命名'
  )
}
export const sites = [
  ['arXiv', 'https://arxiv.org/'],
  ['Semantic Scholar', 'https://www.semanticscholar.org/'],
  ['Crossref', 'https://www.crossref.org/'],
  ['DBLP', 'https://dblp.org/'],
  ['OpenReview', 'https://openreview.net/'],
  ['Zotero', 'https://www.zotero.org/'],
] as const
export const portal = (type: 'venue' | 'patent', term: string) =>
  (type === 'venue' ? 'https://dblp.org/search/venue?q=' : 'https://patents.google.com/?q=') +
  encodeURIComponent(term.trim())
