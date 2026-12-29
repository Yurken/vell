import type { Message, Project, Source, Paper } from '../../shared/model'
import { anchorKey } from '../reader/annotations'
import { unmatchedNumbers } from '../writing/citationNumbers'
import { matchesNote } from './sourceNotes'
import { columns, keys, type Column } from './shared'
import { saveCell, validEvidence } from './reviewHistory'
import { matrixCode, availableForComparison } from './matrixRequest'

export type Suggestion = { source: Source; field: Column; text: string; noteId?: string; selected?: boolean }

export function excerptsFor(paper: Paper, notes: Source[]) {
  const rows = new Map<string, Source>()
  for (const source of [
    ...notes,
    ...(paper.annotations ?? []).map((a) => a.source),
    ...Object.values(paper.evidence ?? {}),
  ]) {
    if (
      !source ||
      !validEvidence(paper.id, source) ||
      !source.quote.trim() ||
      (source.rect && !source.textRegion)
    )
      continue
    rows.set(anchorKey(source), source)
  }
  return [...rows.values()].sort((a, b) => a.page - b.page || (a.start ?? 0) - (b.start ?? 0))
}

const fold = (s: string) => s.trim().replace(/\s+/gu, ' ')
function matchQuote(source: Source, quote: string) {
  const all = fold(source.quote)
  if (quote === all) return source
  if (quote.length < 4) return
  const index = all.indexOf(quote)
  if (index < 0 || all.indexOf(quote, index + 1) >= 0) return
  // PDF text layers can collapse whitespace. Never invent offsets after normalization.
  if (
    source.rect ||
    source.start === undefined ||
    source.end === undefined ||
    source.end - source.start !== all.length ||
    source.quote !== all
  )
    return { paperId: source.paperId, page: source.page, quote }
  const start = source.start + index
  return { ...source, start, end: start + quote.length, quote }
}
export function suggestions(m: Message) {
  const rows: Suggestion[] = []
  let skipped = 0
  const links = m.materialSources ?? (m.source ? [m.source] : [])
  if (
    !m.matrix ||
    m.busy ||
    m.error ||
    !m.materialLabels ||
    !links.length ||
    links.length !== m.materialLabels.length ||
    links.length > 24
  )
    return { rows, skipped }
  const refs = new Map<string, Source>()
  for (const [i, label] of m.materialLabels.entries()) {
    const id = matrixCode(label)
    if (!id || refs.has(id)) return { rows: [], skipped }
    refs.set(id, links[i])
  }
  const seen = new Set<string>()
  for (const line of m.answer.slice(0, 128000).split(/\r?\n/)) {
    if (!line.trim() || /^[\s|｜:-]+$/.test(line)) continue
    const fields = line
      .trim()
      .replace(/^[-*]\s+/, '')
      .replace(/^[|｜]|[|｜]$/g, '')
      .split(/[|｜]/)
      .map((x) => x.trim().replace(/^\*\*(.+)\*\*$/, '$1'))
    const [id, name, text, raw] = fields
    if (id === '材料编号' || id === '编号') continue
    const input = refs.get(id)
    const field = keys.find((k) => columns[k] === name)
    if (
      fields.length !== 4 ||
      !input ||
      !field ||
      !text ||
      text.length > 1600 ||
      !raw ||
      /^(?:未报告|不详|无|—|-|N\/A)$/i.test(text)
    ) {
      skipped++
      continue
    }
    const quote = fold(raw)
    const source =
      matchQuote(input, quote) ?? matchQuote(input, quote.replace(/^(?:“(.*)”|"(.*)"|「(.*)」)$/, '$1$2$3'))
    if (!source) {
      skipped++
      continue
    }
    const key = JSON.stringify([source.paperId, field, text, anchorKey(source)])
    if (seen.has(key)) continue
    if (rows.length >= 72) {
      skipped++
      continue
    }
    seen.add(key)
    rows.push({ text, field, source })
  }
  return { rows, skipped }
}

export function issue(p: Project, row: Suggestion) {
  const { source, field, text } = row
  const paper = p.papers.find((f) => f.id === source.paperId)
  if (!paper || !availableForComparison(p, paper.id)) return '文献已移除或退出对比'
  if (!validEvidence(paper.id, source) || !source.quote.trim()) return '缺少原句'
  if (!matchesNote(p.notes, source, row.noteId)) return '关联笔记已变更，请重新选择'
  if (!keys.includes(field)) return '请选择列'
  const cell = paper.checks?.[field]
  if (
    paper[field].trim() ||
    paper.evidence?.[field] ||
    cell?.checked ||
    cell?.paragraph ||
    cell?.modified !== undefined
  )
    return '保留现有记录'
  if (!text.trim()) return '请填写内容'
  if (text.trim().length > 1600) return '请将内容缩短至 1,600 字符以内'
  const missing = unmatchedNumbers(text, [source.quote])
  if (missing.length) return '原句未见数值 ' + missing.slice(0, 3).join('、')
  return ''
}
export function conflicting(rows: Suggestion[]) {
  const picked = rows.filter((x) => x.selected)
  return new Set(picked.map((x) => JSON.stringify([x.source.paperId, x.field]))).size !== picked.length
}
export function applySuggestions(p: Project, rows: Suggestion[]) {
  const picked = rows.filter((r) => r.selected)
  if (!picked.length || conflicting(picked) || picked.some((r) => issue(p, r))) return false
  for (const { source, field, text, noteId } of picked) {
    const paper = p.papers.find((f) => f.id === source.paperId)!
    saveCell(paper, field, { text: text.trim(), source, noteId, checked: false, selected: false })
  }
  return true
}
