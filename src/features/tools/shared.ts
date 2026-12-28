import {
  blockSources,
  citedPages,
  currentDraft,
  type Draft,
  type Project,
  type Source,
} from '../../shared/model'
import { references } from '../writing/shared'
import type { Hit } from '../workspace/shared'
export function diagnose(p: Project, draft: Draft = currentDraft(p)) {
  const issues: Hit[] = []
  const papers = new Map(references(p, draft).map((f) => [f.id, f]))
  const available = new Set(p.papers.map((f) => f.id))
  const removed = new Set(p.removedPapers?.map((item) => item.paper.id))
  for (const [i, b] of draft.blocks.entries()) {
    const pages = citedPages(b)
    const report = (category: string, source?: Source) => {
      const label =
        source && b.extraSources?.length
          ? (papers.get(source.paperId)?.title || '原文') + ' · 第 ' + source.page + ' 页 · '
          : ''
      issues.push({
        title: '第 ' + (i + 1) + ' 段 · ' + label + (b.text.slice(0, 64) || '空白段落'),
        category,
        tab: 'write',
        draftId: draft.id,
        passage: { blockId: b.id, offset: 0, length: 0 },
      })
    }
    if (!b.text.trim()) report('空白段落')
    if (/\b(?:TODO|FIXME|TBD)\b|待补|待核对/u.test(b.text)) report('待补内容')
    if (!b.web && !pages.length && !b.runId && !b.runIds?.length && !b.section && /\d/.test(b.text))
      report('数字未关联来源')
    const anchors = blockSources(b)
    for (const source of pages) {
      const { paperId, page } = source
      const paper = papers.get(paperId)
      if (removed.has(paperId)) report('原文已移除', source)
      else if (!available.has(paperId) || !paper) report('原文缺失', source)
      else if (!paper.authors || !paper.year) report('书目信息不全', source)
      if (!anchors.some((a) => a.paperId === paperId && a.page === page && (a.quote.trim() || a.rect)))
        report('仅有页码', source)
    }
    if (
      [...(b.runIds ?? []), ...(b.runId ? [b.runId] : [])].some(
        (id) => !p.runs.some((r) => r.id === id) && !draft.frozenRuns?.some((r) => r.id === id),
      )
    )
      report('实验记录缺失')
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
