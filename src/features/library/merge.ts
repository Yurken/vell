import type { Paper, Project } from '../../shared/model'
import { absorbCandidate, doiKey, entries, hasPdf, titleKey, type Entry } from './records'
import { tagsOf } from './shared'
import type { Candidate } from './types'
import { copyBib } from './bibMetadata'

export const mergeFields = {
  title: '标题',
  authors: '作者',
  venue: '期刊或会议',
  year: '年份',
  doi: 'DOI',
  bibKey: '引用键',
  abstract: '摘要',
}
type Field = keyof typeof mergeFields
export const fields = Object.keys(mergeFields) as Field[]
export type MergePlan = { preferred: string; fields: Record<Field, string>; decision: string; bib?: string }
type Group = { basis: string; items: Entry[] }

function identity(item: Entry) {
  const doi = doiKey(item),
    title = titleKey(item),
    year = item.year.normalize('NFKC').trim()
  const keys: string[] = []
  if (doi) keys.push('DOI · ' + doi)
  if (title && year) keys.push('题名与年份 · ' + title + ' · ' + year)
  return keys
}
export function duplicates(items: Entry[]) {
  const byKey = new Map<string, Group>()
  for (const item of items) {
    for (const basis of identity(item)) {
      const group = byKey.get(basis) ?? { basis, items: [] }
      group.items.push(item)
      byKey.set(basis, group)
    }
  }
  const groups = new Map<string, Group>()
  for (const group of byKey.values()) {
    if (group.items.length < 2) continue
    const signature = JSON.stringify(group.items.map((t) => t.id))
    if (!groups.has(signature) || group.basis.startsWith('DOI')) groups.set(signature, group)
  }
  return [...groups.values()]
}

export function mergePlan(preferred: Entry, other: Entry): MergePlan {
  const fieldsToKeep = {} as Record<Field, string>
  for (const key of fields)
    fieldsToKeep[key] = preferred[key]?.trim() || !other[key]?.trim() ? preferred.id : other.id
  const conflict =
    preferred.screening && other.screening && preferred.screening.status !== other.screening.status
  return {
    preferred: preferred.id,
    bib: preferred.bib ? preferred.id : other.bib ? other.id : undefined,
    fields: fieldsToKeep,
    decision: conflict ? '' : preferred.screening || !other.screening ? preferred.id : other.id,
  }
}

export function mergeBlocker(a: Entry, b: Entry) {
  if (a.id === b.id) return '请选择两条不同的文献。'
  if (hasPdf(a) && hasPdf(b)) return '两份 PDF 将各自保留原文、页码和标注。'
  if (doiKey(a) && doiKey(b) && doiKey(a) !== doiKey(b)) return 'DOI 不一致，请先核对文献信息。'
  if (!identity(a).some((key) => identity(b).includes(key))) return '两条记录没有相同的 DOI 或题名与年份。'
  return ''
}

export function mergeEntries(p: Project, aId: string, second: string | Candidate, plan: MergePlan) {
  const items = entries(p)
  const a = items.find((t) => t.id === aId),
    b = typeof second === 'string' ? items.find((t) => t.id === second) : second
  if (!a || !b) return '书目已更改，请重新选择。'
  const incoming = typeof second !== 'string'
  if (incoming && (hasPdf(b) || items.some((item) => item.id === second.id))) return '请选择有效的导入条目。'
  const blocked = mergeBlocker(a, b)
  if (blocked) return blocked
  const choose = (id: string) => (id === a.id ? a : id === b.id ? b : undefined)
  const base = choose(plan.preferred)
  const decision = choose(plan.decision)
  if (!base || fields.some((key) => !choose(plan.fields[key]))) return '请选择要保留的字段。'
  if (!decision) return '请选择要保留的筛选结论。'
  if (plan.bib && !choose(plan.bib)?.bib) return '出版信息已变化，请重新选择。'
  if (!choose(plan.fields.title)!.title.trim()) return '标题不能为空。'
  // The PDF hash and every existing page anchor remain stable even when
  // the user prefers the candidate's bibliographic metadata.
  const kept = incoming || hasPdf(a) ? a : hasPdf(b) ? b : base
  const absorbed = kept === a ? b : a
  if (hasPdf(absorbed)) return 'PDF 需要独立保存。'
  const bib = plan.bib ? choose(plan.bib)?.bib : (kept.bib ?? absorbed.bib)
  if (bib) kept.bib = copyBib(bib)
  for (const key of fields) {
    const source = choose(plan.fields[key])!
    if (key === 'venue' || key === 'bibKey') kept[key] = source[key]
    else kept[key] = source[key] ?? ''
  }
  kept.tags = tagsOf([a.tags, b.tags].join(',')).join('，')
  if (!incoming) absorbCandidate(p, kept, absorbed, decision.screening)
  return ''
}

export const linked = (p: Project, a: string, b: string) =>
  p.paperVersions?.some((pair) => (pair.a === a && pair.b === b) || (pair.a === b && pair.b === a)) ?? false
export function linkPapers(p: Project, a: string, b: string) {
  if (a === b || !p.papers.some((t) => t.id === a) || !p.papers.some((t) => t.id === b) || linked(p, a, b))
    return false
  ;(p.paperVersions ??= []).push({ a, b })
  return true
}

export function unlinkPapers(p: Project, a: string, b: string) {
  p.paperVersions = p.paperVersions?.filter((v) => !(v.a === a && v.b === b) && !(v.a === b && v.b === a))
}

export function versionIndex(p: Pick<Project, 'papers' | 'paperVersions'>) {
  const papers = new Map(p.papers.map((item) => [item.id, item]))
  const result = new Map<string, Paper[]>()
  function add(item: Paper, peer: Paper) {
    const list = result.get(item.id) ?? []
    if (!list.some((t) => t.id === peer.id)) list.push(peer)
    result.set(item.id, list)
  }
  for (const { a, b } of p.paperVersions ?? []) {
    const left = papers.get(a),
      right = papers.get(b)
    if (left && right && a !== b) {
      add(left, right)
      add(right, left)
    }
  }
  return result
}
