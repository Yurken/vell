import {
  blockSources,
  citedPages,
  currentDraft,
  type Draft,
  type Project,
  type Source,
} from '../../shared/model'
import { references } from '../writing/shared'
import { firstNumber } from '../writing/citationNumbers'
import type { Hit } from '../workspace/shared'

type Span = { offset: number; length: number }

export function findingHit(draft: Draft, index: number, category: string, range?: Span, label = ''): Hit {
  const block = draft.blocks[index]
  const offset = range?.offset ?? 0
  const start = Math.max(0, offset - 18)
  const excerpt = (start ? '…' : '') + block.text.slice(start, start + 64)
  return {
    title: '第 ' + (index + 1) + ' 段 · ' + label + (excerpt || '空白段落'),
    category,
    tab: 'write',
    draftId: draft.id,
    passage: { blockId: block.id, offset, length: range?.length ?? 0 },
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
    const pages = citedPages(b)
    const report = (category: string, source?: Source, range?: Span) => {
      const label =
        source && b.extraSources?.length
          ? (papers.get(source.paperId)?.title || '原文') + ' · 第 ' + source.page + ' 页 · '
          : ''
      issues.push(findingHit(draft, i, category, range, label))
    }
    if (!b.text.trim()) report('空白段落')
    const marker = /\b(?:TODO|FIXME|TBD)\b|待补|待核对/u.exec(b.text)
    if (marker) report('待补内容', undefined, { offset: marker.index, length: marker[0].length })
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
      if (number) report('数字未关联来源', undefined, number)
    }
    const anchors = blockSources(b)
    for (const source of pages) {
      const { paperId, page } = source
      const paper = papers.get(paperId)
      if (!p && !paper) report('未留存书目', source)
      else if (removed.has(paperId)) report('原文已移除', source)
      else if ((p && !available.has(paperId)) || !paper) report('原文缺失', source)
      else if (!paper.authors || !paper.year) report('书目信息不全', source)
      if (!anchors.some((a) => a.paperId === paperId && a.page === page && (a.quote.trim() || a.rect)))
        report('仅有页码', source)
    }
    if ((b.runId && missingRun(b.runId)) || b.runIds?.some(missingRun)) report('实验记录缺失')
  }
  return issues
}
export function cleanMarkdown(text: string) {
  let fence = ''
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const begin = line.match(/^\s*(`{3,}|~{3,})/)?.[1]
      if (begin) {
        if (!fence) fence = begin
        else if (begin.startsWith(fence)) fence = ''
        return line
      }
      if (fence) return line
      return line
        .replace(/^(#{1,6})([^#\s])/, '$1 $2')
        .replace(/\t+$/, '')
        .replace(/ {3,}$/, '  ')
    })
    .join('\n')
}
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
