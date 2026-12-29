import { blockSources, type Draft, type Project, type Reference } from '../../shared/model'
import { bibliographyForm, bibliographyValue } from '../library/bibliographicForm'
import { copyBib } from '../library/bibMetadata'
import { citationKeys, citeKey, validBibKey } from '../library/keys'
import { references, snapshot } from './shared'
import { referenceKey } from './versionEvidence'

// A PDF record can contain annotations, filenames and reading history. Neither the
// editor nor a saved draft receives the original object or any non-bibliographic field.
function fields({ id, title, authors, year, doi, venue, bibKey, bib }: Reference): Reference {
  return { id, title, authors, year, doi, venue, bibKey, bib: copyBib(bib) }
}

export function draftReference(p: Project, d: Draft, paperId: string) {
  if (
    !paperId?.trim() ||
    paperId.startsWith('web:') ||
    !p.drafts.includes(d) ||
    p.drafts.filter((other) => other.id === d.id).length !== 1 ||
    d.blocks.some((b) => b.web?.id === paperId)
  )
    return
  const locations = d.blocks.flatMap((b) => [
    ...blockSources(b).flatMap((s, i) => (s.paperId === paperId ? [[b.id, i, s.page]] : [])),
    ...(b.referenceIds?.includes(paperId) ? [[b.id, 'reference']] : []),
  ])
  if (!locations.length) return

  const saved = d.frozenPapers?.filter((r) => r.id === paperId) ?? []
  const files = p.papers.filter((f) => f.id === paperId)
  const removed = p.removedPapers?.filter((r) => r.paper.id === paperId) ?? []
  if (saved.length > 1 || files.length + removed.length > 1 || saved[0]?.url || saved[0]?.accessed) return
  const current = saved[0] ?? files[0] ?? removed[0]?.paper
  const reference: Reference = current
    ? fields(current)
    : { id: paperId, title: '', authors: '', year: '', doi: '' }
  const live = files.length ? fields(files[0]) : undefined
  return {
    projectId: p.id,
    draftId: d.id,
    activeDraftId: p.draftId,
    reference,
    live,
    pinned: !!saved.length,
    missing: !current,
    signature: JSON.stringify([p.id, d.id, p.draftId, paperId, locations, saved.length, removed.length]),
  }
}

export type ReferenceEdit = NonNullable<ReturnType<typeof draftReference>>

function clean(ref: Reference): Reference {
  return { id: ref.id, ...bibliographyValue(bibliographyForm(ref)), bib: copyBib(ref.bib) }
}

function conflict(p: Project, d: Draft, id: string, bibKey: string) {
  const key = bibKey.toLowerCase()
  const refs = references(p, d)
  const keys = citationKeys(refs)
  // TeX still emits a fallback key for a cited PDF with no bibliography entry.
  for (const b of d.blocks)
    for (const { paperId } of blockSources(b))
      if (paperId !== id && !keys.has(paperId) && citeKey(paperId).toLowerCase() === key) return true
  return refs.some(
    (r) =>
      r.id !== id &&
      ((validBibKey(r.bibKey) ?? citeKey(r.id)).toLowerCase() === key ||
        keys.get(r.id)?.toLowerCase() === key),
  )
}

function resolve(p: Project, base: ReferenceEdit, next: Reference) {
  if (p.id !== base.projectId || p.draftId !== base.activeDraftId) return '项目或文稿已切换，请重新打开。'
  const d = p.drafts.find((item) => item.id === base.draftId)
  if (!d) return '文稿已删除。'
  const fresh = draftReference(p, d, base.reference.id)
  if (
    !fresh ||
    fresh.signature !== base.signature ||
    referenceKey(fresh.reference) !== referenceKey(base.reference) ||
    (fresh.live && referenceKey(fresh.live)) !== (base.live && referenceKey(base.live))
  )
    return '引用或书目已变化，请重新打开。'
  if (!next || next.id !== fresh.reference.id || next.url || next.accessed) return '引用与当前书目不符。'
  const values = [next.title, next.authors, next.year, next.doi, next.venue ?? '', next.bibKey ?? '']
  if (values.some((value) => typeof value !== 'string' || /\p{Cc}/u.test(value.trim())))
    return '请检查书目字段。'
  const item = clean({ ...next, bib: fresh.reference.bib })
  if (!item.title) return '请填写标题。'
  const before = clean(fresh.reference)
  if (referenceKey(item) === referenceKey(before)) return '书目未修改。'
  // Older manuscripts may already use automatically disambiguated keys.
  if (item.bibKey && item.bibKey !== before.bibKey) {
    if (!validBibKey(item.bibKey)) return '引用键须以字母或数字开头，限 80 个字符。'
    if (conflict(p, d, item.id, item.bibKey)) return '本稿已使用该引用键。'
  }
  return { d, item, pinned: fresh.pinned }
}

export function referenceProblem(p: Project, base: ReferenceEdit, next: Reference): string {
  const result = resolve(p, base, next)
  return typeof result === 'string' ? result : ''
}

export function saveReference(p: Project, base: ReferenceEdit, next: Reference): boolean {
  const result = resolve(p, base, next)
  if (typeof result === 'string') return false
  const { d, item, pinned } = result
  snapshot(d, p)
  d.versions[0].label = '修改书目前'
  d.frozenPapers = pinned
    ? d.frozenPapers!.map((r) => (r.id === item.id ? item : r))
    : [...(d.frozenPapers ?? []), item]
  return true
}
