import {
  paperTab,
  type Project,
  type Source,
  type WebExcerpt,
  type AssistantMaterial,
} from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { sourceAt, findMatches } from '../reader/shared'
import type { IndexedPaper } from './useFullText'

export type Passage = {
  web?: WebExcerpt
  id: string
  hit: Hit
  material: AssistantMaterial
  extraSources?: Source[]
  literal?: boolean
}
export type Scope = 'notes' | 'papers' | 'write' | 'experiments' | 'submission' | 'plan' | 'all'
export const scopes: Record<Scope, string> = {
  all: '全部资料',
  notes: '笔记',
  papers: '文献',
  write: '文稿',
  experiments: '实验',
  submission: '投稿',
  plan: '研究计划',
}
export function within(hit: Hit, scope: Scope) {
  if (scope === 'all') return true
  return scope === 'papers'
    ? hit.tab === 'papers' || hit.tab === 'matrix' || hit.tab.startsWith('pdf:')
    : hit.tab === scope
}

// Keep all offsets in the PDF text layer's original UTF-16 coordinate space.
export function sections(text: string, max = 460) {
  const out: { start: number; end: number }[] = []
  for (let from = 0; from < text.length; ) {
    let end = Math.min(text.length, from + max)
    if (end < text.length) {
      if (/[\uDC00-\uDFFF]/u.test(text[end])) end--
      const cut = text.slice(from, end).search(/[。！？.\n][^。！？.\n]{0,136}$/u)
      if (cut >= max / 2) end = from + cut + 1
    }
    const chunk = text.slice(from, end)
    if (chunk.trim())
      out.push({ start: from + chunk.length - chunk.trimStart().length, end: from + chunk.trimEnd().length })
    from = end
  }
  return out
}
export function pagePassages(paper: IndexedPaper, number: number) {
  const label = paper.title + ' · 第 ' + number + ' 页'
  const text = paper.pages[number - 1]
  const results: Passage[] = []
  for (const section of sections(text)) {
    const source = sourceAt(paper.id, number, text, section)
    if (!source) continue
    const hit = { tab: paperTab(paper.id), source, category: label, title: source.quote }
    results.push({
      id: paper.id + ':' + number + ':' + section.start,
      hit,
      material: { label, text: source.quote, source },
    })
  }
  return results
}

export function exactPages(papers: IndexedPaper[], query: string, cap: number) {
  const out: Passage[] = []
  if (!query.trim()) return out
  for (const paper of papers) {
    for (const [index, text] of paper.pages.entries()) {
      const match = findMatches(text, query, 1)[0]
      if (!match) continue
      const source = sourceAt(paper.id, index + 1, text, match)
      if (!source) continue
      const passage = pagePassages(paper, index + 1).find(
        (p) => (p.hit.source!.start ?? 0) <= match.start && (p.hit.source!.end ?? 0) >= match.end,
      )
      const excerpt = text.slice(Math.max(0, match.start - 25), match.end + 58).replace(/\s+/gu, ' ')
      const category = paper.title + ' · 第 ' + (index + 1) + ' 页'
      out.push({
        id: passage?.id ?? paper.id + ':' + (index + 1) + ':' + match.start,
        hit: { title: excerpt, tab: paperTab(paper.id), source, category },
        material: passage?.material ?? { label: category, text: source.quote, source },
      })
      if (out.length >= cap) return out
    }
  }
  return out
}

// Full text and private code, conversations, and raw logs are excluded from this default scope.
export function projectPassages(p: Project, scope: Scope) {
  const items: Passage[] = []
  function add(
    id: string,
    text: string,
    category: string,
    dest: Omit<Hit, 'title' | 'category'>,
    source?: Source,
    web?: WebExcerpt,
    extraSources?: Source[],
  ) {
    const hit = { ...dest, category, title: '' }
    if (!within(hit, scope)) return
    for (const { start, end } of sections(text)) {
      const fragment = text.slice(start, end)
      const passage = hit.passage ? { ...hit.passage, offset: start, length: end - start } : undefined
      items.push({
        web,
        extraSources,
        id: id + ':' + start,
        hit: { ...hit, title: fragment, passage },
        material: { label: category, text: fragment, source },
      })
    }
  }
  for (const f of p.papers) {
    add(
      'ref:' + f.id,
      [f.title, f.authors, f.venue, f.year, f.abstract].filter(Boolean).join('\n'),
      '文献 · ' + f.title,
      { tab: paperTab(f.id) },
    )
    for (const a of f.annotations ?? [])
      add(
        'annotation:' + a.id,
        a.note || a.source.quote,
        '标注 · ' + f.title + ' · 第 ' + a.source.page + ' 页',
        { tab: paperTab(f.id), source: a.source },
        a.source,
      )
    for (const k of ['method', 'dataset', 'result'] as const)
      add(
        'matrix:' + f.id + ':' + k,
        f[k],
        '文献对比 · ' + f.title,
        {
          tab: 'matrix',
          comparisonId: f.id,
          matrixCell: { paperId: f.id, field: k },
          source: f.evidence?.[k],
        },
        f.evidence?.[k],
      )
  }
  for (const c of p.candidates ?? [])
    add(
      'candidate:' + c.id,
      [c.title, c.authors, c.venue, c.year, c.abstract].filter(Boolean).join('\n'),
      '候选文献 · ' + c.title,
      { tab: 'papers', candidateId: c.id },
    )
  add('question', p.question, '研究问题', { tab: 'plan' })
  for (const item of p.plans ?? [])
    add(
      'plan:' + item.id,
      item.versions[0].text,
      item.kind,
      { tab: 'plan', planId: item.id },
      undefined,
      undefined,
      item.versions[0].sources.map((x) => x.source),
    )
  for (const note of p.notes)
    add(
      'note:' + note.id,
      note.text,
      '笔记 · ' + note.text.split('\n')[0].slice(0, 38),
      { tab: 'notes', noteId: note.id },
      note.source,
      note.web,
    )
  for (const d of p.drafts)
    for (const [i, b] of d.blocks.entries())
      add(
        'draft:' + d.id + ':' + b.id,
        b.text,
        d.title + ' · 第 ' + (i + 1) + ' 段',
        { tab: 'write', draftId: d.id, passage: { blockId: b.id, offset: 0, length: 0 } },
        b.source,
        b.web,
        b.extraSources,
      )
  for (const r of p.runs)
    add(
      'run:' + r.id,
      [r.name, r.status, r.result, r.failure].filter(Boolean).join('\n'),
      '实验 · ' + r.name,
      { tab: 'experiments', runId: r.id },
      r.source,
    )
  for (const s of p.submissions)
    for (const c of s.comments)
      add(
        'review:' + s.id + ':' + c.id,
        [c.text, c.reply].filter(Boolean).join('\n\n'),
        '审稿意见 · ' + s.venue,
        { tab: 'submission', review: { submissionId: s.id, commentId: c.id } },
      )
  return items
}

export function vectorCorpus(project: Project, scope: Scope, papers: IndexedPaper[], only?: string) {
  const corpus = only ? [] : projectPassages(project, scope)
  if (scope === 'all' || scope === 'papers')
    for (const paper of papers) {
      if (only && paper.id !== only) continue
      for (let i = 1; i <= paper.pages.length; i++) {
        corpus.push(...pagePassages(paper, i))
        if (corpus.length > 20000) return corpus
      }
    }
  return corpus
}
