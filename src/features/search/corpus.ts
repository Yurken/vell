import { sectionRanges, sections } from './sections'
import { texRecords } from './texSearch'
import { annotationRecords, type AnnotationRecord } from './annotationSearch'
import { runExcerptText } from './runExcerpt'
import { markdownTitle } from '../notes/markdown'
import { noteContext, premiseSources } from '../notes/premises'
export { sections } from './sections'
import {
  paperTab,
  type Paper,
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
  searchTitle?: string
  identifierTitle?: string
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
  if (scope === 'plan') return hit.tab === 'home' && (!!hit.planId || hit.category === '研究问题')
  return scope === 'papers'
    ? hit.tab === 'papers' || hit.tab === 'matrix' || hit.tab.startsWith('pdf:')
    : hit.tab === scope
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

export function annotationPassages({ id, title, hit }: AnnotationRecord): Passage[] {
  return sections(title).map(({ start, end }) => {
    const text = title.slice(start, end)
    return {
      id: start === 0 && end === title.length ? id : id + ':' + start,
      hit: { ...hit, title: text },
      material: { label: hit.category, text, source: hit.source },
    }
  })
}

function addAnnotations(items: Passage[], paper: Paper) {
  for (const row of annotationRecords(paper)) for (const item of annotationPassages(row)) items.push(item)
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
    if (scope === 'all' || scope === 'papers') addAnnotations(items, f)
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
  add('question', p.question, '研究问题', { tab: 'home' })
  for (const item of p.plans ?? [])
    add(
      'plan:' + item.id,
      item.versions[0].text,
      item.kind,
      { tab: 'home', planId: item.id },
      undefined,
      undefined,
      item.versions[0].sources.map((x) => x.source),
    )
  for (const note of p.notes) {
    const title = note.title?.trim()
    const first = items.length
    add(
      'note:' + note.id,
      noteContext(note),
      '笔记 · ' + (title || note.text.split('\n')[0]).slice(0, 38),
      { tab: 'notes', noteId: note.id },
      note.source,
      note.web,
      premiseSources(note),
    )
    // Rank a title once, without changing the source text used for quotes and drafts.
    if (title && items[first]) items[first].searchTitle = title
    if (items.length > first + 1) {
      const heading = title || markdownTitle(note.text).title
      for (let i = first + 1; i < items.length; i++) items[i].identifierTitle = heading
    }
  }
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
  for (const r of p.runs) {
    const first = items.length
    add('run:' + r.id, runExcerptText(r), '实验 · ' + r.name, { tab: 'experiments', runId: r.id }, r.source)
    for (let i = first + 1; i < items.length; i++) items[i].identifierTitle = r.name
  }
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

export const keywordLimit = 20000

// User-written LaTeX outside the paragraph editor is searchable locally.
// Keep these navigation targets separate from the embedding corpus.
export function localTexPassages(project: Project, scope: Scope): Passage[] {
  if (scope !== 'all' && scope !== 'write') return []
  const items: Passage[] = []
  for (const draft of project.drafts) {
    for (const { id, title, fields: [text], hit } of texRecords(draft)) {
      let first = true
      for (const { start, end } of sectionRanges(text, 460)) {
        const fragment = text.slice(start, end)
        items.push({
          id: id + ':' + start,
          searchTitle: first ? title : undefined,
          identifierTitle: hit.texMatch.name,
          hit: {
            ...hit,
            title: fragment,
            texMatch: { ...hit.texMatch, offset: start, length: end - start },
          },
          material: { label: hit.category, text: fragment },
        })
        first = false
        if (items.length > keywordLimit) return items
      }
      // Empty files are still discoverable by name.
      if (first && title) {
        items.push({
          id: id + ':0',
          searchTitle: title,
          hit: { ...hit, title },
          material: { label: hit.category, text: '' },
        })
        if (items.length > keywordLimit) return items
      }
    }
  }
  return items
}

export function vectorCorpus(project: Project, scope: Scope, papers: IndexedPaper[], only?: string) {
  const corpus = only ? [] : projectPassages(project, scope)
  if (scope === 'all' || scope === 'papers') {
    const selected = only && project.papers.find((p) => p.id === only)
    if (selected) addAnnotations(corpus, selected)
    for (const paper of papers) {
      if (only && paper.id !== only) continue
      for (let i = 1; i <= paper.pages.length; i++) {
        corpus.push(...pagePassages(paper, i))
        if (corpus.length > keywordLimit) return corpus
      }
    }
  }
  return corpus
}
