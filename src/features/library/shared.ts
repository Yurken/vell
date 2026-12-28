import type { Candidate } from './types'
import type { EditProject, Go, Paper, Project, Source, Note } from '../../shared/model'

export interface LibraryProps {
  project: Project
  edit: EditProject
  go: Go
  onImport: () => void
  openSource: (source: Source) => void
  notify: (text: string) => void
  onInsert: (source: Source) => void
  onGlobal?: () => void
  discover?: { query: string; id: string }
  onDiscoverClosed?: () => void
  allowOnline?: boolean
  onSettings?: () => void
}

export type Metadata = Pick<
  Paper,
  'title' | 'authors' | 'year' | 'doi' | 'tags' | 'abstract' | 'bibKey' | 'venue'
>
export const columns = { method: '方法', dataset: '数据集', result: '结果' } as const
export type Column = keyof typeof columns
export const keys = Object.keys(columns) as Column[]
export type Extract = Note & { source: Source }
export type EditCell = { paper: Paper; field: Column }

export function groupExcerpts(notes: Note[]) {
  const grouped = new Map<string, Extract[]>()
  for (const note of notes) {
    if (!note.source) continue
    const arr = grouped.get(note.source.paperId) ?? []
    arr.push({ ...note, source: note.source })
    grouped.set(note.source.paperId, arr)
  }
  return grouped
}

const fold = (input: string) => input.normalize('NFKC').toLowerCase()
export const tagsOf = (text: string) => [
  ...new Set(
    text
      .split(/[,，;；、\n]/)
      .map((t) => t.trim())
      .filter(Boolean),
  ),
]

export function filterPapers(papers: Paper[], notes: Map<string, Extract[]>, query: string) {
  const words = fold(query).split(/\s+/u).filter(Boolean)
  if (!words.length) return papers
  return papers.filter((paper) => {
    const text = fold(
      [
        paper.title,
        paper.authors,
        paper.venue,
        paper.year,
        paper.fileName,
        paper.doi,
        paper.bibKey,
        paper.tags,
        paper.abstract,
        paper.screening?.reason,
        ...(paper.screeningHistory?.map((s) => s.reason) ?? []),
        ...keys.map((k) => paper[k]),
        ...(notes.get(paper.id) ?? []).flatMap((n) => [n.text, n.source.quote]),
      ].join('\n'),
    )
    return words.every((word) => text.includes(word))
  })
}

export function effectiveSelection(project: Pick<Project, 'comparisonIds' | 'papers' | 'candidates'>) {
  const available = new Set(
    [...project.papers, ...(project.candidates ?? [])]
      .filter((p) => p.screening?.status !== 'excluded')
      .map((p) => p.id),
  )
  return new Set(project.comparisonIds?.filter((id) => available.has(id)))
}

export function updateCell(paper: Paper, field: Column, text: string, source?: Source, checked = false) {
  if (source && source.paperId !== paper.id) throw new Error('摘录与当前文献不匹配')
  const previous = paper.checks?.[field]
  const before = paper.evidence?.[field]
  const changed =
    paper[field] !== text.trim() ||
    before?.quote !== source?.quote ||
    before?.page !== source?.page ||
    before?.start !== source?.start ||
    before?.end !== source?.end ||
    JSON.stringify(before?.rect) !== JSON.stringify(source?.rect)
  const history = previous?.history ?? []
  if (changed && paper[field])
    history.unshift({
      text: paper[field],
      source: before,
      modified: previous?.modified,
      checked: previous?.checked,
      paragraph: previous?.paragraph,
    })
  const reviewed = !!(checked && text.trim() && (source?.quote.trim() || source?.rect) && source.page > 0)
  paper.checks ??= {}
  paper.checks[field] = {
    modified: Date.now(),
    checked: reviewed,
    selected: !changed && reviewed && previous?.selected,
    paragraph: changed ? undefined : previous?.paragraph,
    history,
  }
  paper[field] = text.trim()
  if (!paper.evidence) paper.evidence = {}
  if (source && paper[field]) paper.evidence[field] = source
  else delete paper.evidence[field]
}

function escapeCell(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\|*_[\]~\x60]/g, '\\$&')
    .replace(/[\r\n]+/g, '<br>')
}

export function exportMatrix(papers: (Paper | Candidate)[]) {
  const quotes: string[] = []
  const rows = papers.map((p) => {
    const title = [p.title, p.authors, p.venue, p.year, p.doi].filter(Boolean).join(' · ')
    if (!('fileName' in p)) {
      const availability = p.abstract.trim() ? '仅摘要' : '仅书目'
      return '| ' + [escapeCell(title), availability, '—', '—', '—'].join(' | ') + ' |'
    }
    const cells = keys.map((key) => {
      const text = escapeCell(p[key] || '—')
      const source = p.evidence?.[key]
      if (!p[key]) return text
      if (!source || source.paperId !== p.id || source.page < 1 || !(source.quote.trim() || source.rect))
        return text + '（待核对）'
      const n = quotes.length + 1
      quotes.push(
        n +
          '. ' +
          escapeCell(p.title) +
          ' · 第 ' +
          source.page +
          ' 页　' +
          escapeCell(source.rect ? '框选区域' : source.quote),
      )
      return (
        text +
        ' [' +
        n +
        ']' +
        (p.checks?.[key]?.checked && p.screening?.status !== 'excluded' ? '' : '（待核对）')
      )
    })
    return '| ' + [escapeCell(title), '全文', ...cells].join(' | ') + ' |'
  })
  return [
    '# 文献对比',
    '',
    '| 文献 | 可用材料 | 方法 | 数据集 | 结果 |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    ...(quotes.length ? ['', '## 引用原文', '', ...quotes] : []),
    '',
  ].join('\n')
}
