import { uid, type Project } from '../../shared/model'
import { activePlanTarget, type EvidenceTarget } from '../research/planEvidence'
import { copyCitation, sameCitation } from './citationIdentity'
import { hasPdf, pairPdf, previewRecords, type ImportRow } from './records'
import type { Candidate, Citation } from './types'

const fold = (s: string) => s.normalize('NFKC').toLowerCase().trim().replace(/\s+/gu, ' ')
export type Match = { row: ImportRow; index: number; file: File; by: '题名' | '引用键' }
export type PdfBatch = { projectId: string; records: Citation[]; target?: EvidenceTarget }
export type ConfirmedPdf = Match & { id: string }

// Only names from the user's file picker participate. Never examine paths
// declared by the bibliography or read the contents while producing suggestions.
export function adjacentPdfs(rows: ImportRow[], added: ImportRow[], files: readonly File[]) {
  const indexed = new Map<string, File | null>()
  let count = 0
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name) || /[/\\\p{Cc}]/u.test(file.name) || file.name.startsWith('.')) continue
    const name = fold(file.name.slice(0, -4))
    if (!name) continue
    count++
    indexed.set(name, indexed.has(name) ? null : file)
  }
  const selected = new Set(added)
  const claims = new Map<File, number>()
  const candidates: Match[] = []
  let conflicts = 0
  rows.forEach((row, index) => {
    if (row.status === 'duplicate' || row.status === 'incomplete') return
    const names = new Map<string, Match['by']>()
    for (const item of [row.item, row.existing]) {
      if (!item) continue
      if (item.title) names.set(fold(item.title), '题名')
      if (item.bibKey) names.set(fold(item.bibKey), '引用键')
    }
    const choices: Match[] = []
    let duplicate = false
    for (const [name, by] of names) {
      const file = indexed.get(name)
      if (file === null) duplicate = true
      if (!file) continue
      claims.set(file, (claims.get(file) ?? 0) + 1)
      choices.push({ row, index, file, by })
    }
    if (row.status !== 'candidate' && !(row.status === 'new' && selected.has(row))) return
    if (choices.length === 1 && !duplicate) candidates.push(choices[0])
    else if (duplicate || choices.length > 1) conflicts++
  })
  const matches = candidates.flatMap((match) => {
    if (claims.get(match.file) === 1) return [{ ...match, row: structuredClone(match.row) }]
    conflicts++
    return []
  })
  return { count, matches, conflicts }
}

// Check every selection before touching the project. A matching filename does
// not authorize reopening a removed PDF or consuming an existing paper.
export function checkAdjacent(project: Project, batch: PdfBatch, chosen: ConfirmedPdf[]) {
  if (project.id !== batch.projectId) return '项目已切换，请重新选择。'
  if (batch.target && (!activePlanTarget(project, batch.target) || project.view !== 'papers'))
    return '目标计划已变更，请重新查找依据。'
  const ids = new Set([
    ...project.papers.map((f) => f.id),
    ...(project.removedPapers ?? []).map((r) => r.paper.id),
  ])
  const existing = new Set<string>()
  const counts = new Map<string, number>()
  for (const item of project.candidates ?? []) counts.set(item.id, (counts.get(item.id) ?? 0) + 1)
  const rows = previewRecords(project, batch.records)
  for (const { index, row, id, file } of chosen) {
    if (!/^[0-9a-f]{64}$/.test(id)) return '文件校验失败，请重新选择。'
    if (ids.has(id)) return file.name + ' 与项目、已移除文献或本批其他文件重复，请单独核对。'
    ids.add(id)
    const live = rows[index]
    if (
      !live ||
      (live.existing && counts.get(live.existing.id) !== 1) ||
      !sameCitation(live.item, row.item) ||
      live.status !== row.status ||
      !['new', 'candidate'].includes(row.status) ||
      JSON.stringify(live.existing) !== JSON.stringify(row.existing)
    )
      return '书目已变更，请重新选择。'
    const key = live.existing ? 'existing:' + live.existing.id : 'new:' + index
    if (existing.has(key)) return '同一条书目对应多份 PDF，请单独核对。'
    existing.add(key)
  }
  return ''
}

export function attachAdjacent(project: Project, batch: PdfBatch, chosen: ConfirmedPdf[]) {
  const issue = checkAdjacent(project, batch, chosen)
  if (issue || !chosen.length) return issue
  const next = { ...project, papers: project.papers.slice(), topics: project.topics?.map((t) => ({ ...t })) }
  const fresh: Candidate[] = []
  const work = chosen.map(({ row, file, id }) => {
    const item = row.existing
    if (item && !hasPdf(item)) return { id, file, entry: item }
    const entry = { ...copyCitation(row.item), id: uid() }
    fresh.push(entry)
    return { id, file, entry }
  })
  next.candidates = [...fresh, ...(project.candidates ?? [])]
  for (const { id, file, entry } of work.reverse()) {
    const issue = pairPdf(next, entry.id, { id, name: file.name, size: file.size })
    if (issue) return issue
  }
  Object.assign(project, next)
  if (!next.libraryTopic) delete project.libraryTopic
  return ''
}
