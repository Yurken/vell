import type {
  Project,
  Draft,
  Snapshot,
  Submission,
  SubmissionMaterials,
  SubmissionTarget,
} from '../../shared/model'
import { archived } from './revisions'
import { archivedIssues, reviewIssues } from '../writing/reviewFindings'

export type Field = keyof SubmissionMaterials
export const fieldLabels = { abstract: '摘要', letter: '投稿信', review: '预审意见' }
export const emptyMaterials = (): SubmissionMaterials => ({ abstract: '', letter: '', review: '' })
export function currentEntry(p: Project, t: SubmissionTarget) {
  const s = p.submissions.find((x) => x.id === t.submissionId)
  return s && s.draftId === t.draftId && s.venue === t.venue && !archived(p, s.id) ? s : undefined
}
export function replaceMaterial(p: Project, t: SubmissionTarget, before: string, text: string) {
  const entry = currentEntry(p, t)
  if (!entry || (entry.materials?.[t.field] ?? '') !== before || !text.trim()) return false
  const fields = (entry.materials ??= emptyMaterials())
  fields[t.field] = text.trim()
  return true
}
const textIssues = new Set(['空白段落', '待补内容', '缺少图题'])
const sourceIssues = new Set([
  '书目信息不全',
  '原文已移除',
  '原文缺失',
  '仅有页码',
  '未留存书目',
  '页码待核对',
  '选区无原句',
  '网页无摘录',
  '关联笔记已删除',
  '原对比项已移除',
])
function groupChecks<T extends { category: string }>(issues: T[]) {
  return [
    { label: '正文', items: issues.filter((x) => textIssues.has(x.category)) },
    {
      label: '结果与证据',
      items: issues.filter((x) => !textIssues.has(x.category) && !sourceIssues.has(x.category)),
    },
    {
      label: '引用与书目',
      items: issues.filter((x) => sourceIssues.has(x.category)),
    },
  ]
}

export function checks(project: Project, draft: Draft) {
  return groupChecks(reviewIssues(project, draft))
}

export function archivedChecks(snapshot: Snapshot) {
  return groupChecks(archivedIssues(snapshot))
}

export function manuscriptAbstract(d: Draft) {
  const at = d.blocks.findIndex((b) => b.section && /^(摘要|abstract)$/i.test(b.text.trim()))
  if (at < 0) return ''
  const result: string[] = []
  for (const b of d.blocks.slice(at + 1)) {
    if (b.section) break
    if (b.text.trim()) result.push(b.text.trim())
  }
  return result.join('\n\n')
}
export function activeRounds(p: Project, includeArchived: boolean, query: string) {
  const ids = new Set(p.submissions.map((s) => s.previousId))
  const titles = new Map(p.drafts.map((d) => [d.id, d.title]))
  const term = query.trim().toLocaleLowerCase()
  return p.submissions
    .filter((s) => includeArchived || !ids.has(s.id))
    .map((s) => ({
      s,
      archived: ids.has(s.id),
      title: s.snapshot?.title ?? titles.get(s.draftId) ?? '文稿未找到',
    }))
    .filter((row) => [row.s.venue, row.title, row.s.status].join(' ').toLocaleLowerCase().includes(term))
    .sort((a, b) => (a.s.deadline || '9999').localeCompare(b.s.deadline || '9999'))
}
export function frozenContents(s: Submission) {
  const names: string[] = []
  if (s.submittedPdf) names.push('送审稿.pdf')
  if (s.sentMaterials?.abstract.trim()) names.push('摘要.txt')
  if (s.sentMaterials?.letter.trim()) names.push('投稿信.txt')
  return names
}
