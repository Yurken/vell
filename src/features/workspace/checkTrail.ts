import type { Project } from '../../shared/model'
import type { Hit } from './shared'

type Marker = Pick<NonNullable<Hit['passage']>, 'blockId' | 'offset' | 'citation'> & { category: string }
export type CheckTrail = {
  projectId: string
  draftId: string
  review?: Project['review']
  current: Marker
  next?: Marker
  following?: Marker
  index: number
}

function marker(row?: Hit): Marker | undefined {
  if (!row?.passage) return
  const { blockId, offset, citation } = row.passage
  return { blockId, category: row.category, offset, citation }
}

export function checkKey(row: Hit) {
  return JSON.stringify([row.draftId, marker(row)])
}

export function markCheck(
  p: Project,
  item: Hit,
  items: Hit[],
  submissionId?: string,
): CheckTrail | undefined {
  const current = marker(item)
  const index = items.indexOf(item)
  if (!current || !item.draftId || index < 0) return
  const review = !submissionId
    ? undefined
    : p.review?.submissionId === submissionId
      ? { ...p.review }
      : { submissionId }
  const next = marker(items[index + 1])
  // One repair can resolve several pages of the same paper at once.
  const paper = current.citation?.paperId
  const following =
    paper && next?.citation?.paperId === paper
      ? marker(items.find((row, i) => i > index && row.passage?.citation?.paperId !== paper))
      : undefined
  return { projectId: p.id, draftId: item.draftId, review, current, next, following, index }
}

export function checkDestination(p: Project, trail: CheckTrail): Hit | undefined {
  if (p.id !== trail.projectId || !p.drafts.some((d) => d.id === trail.draftId)) return
  const common = { title: '', category: '校验', draftId: trail.draftId }
  if (!trail.review) return { ...common, tab: 'write' }
  const entry = p.submissions.find((s) => s.id === trail.review?.submissionId)
  if (!entry || entry.draftId !== trail.draftId || p.submissions.some((s) => s.previousId === entry.id))
    return
  return { ...common, tab: 'submission', submissionField: 'review', review: trail.review }
}

// Match fresh findings by passage. A fixed item disappears, so prefer its original
// successor before falling back to the closest surviving position.
export function resumeCheck(items: Hit[], trail?: CheckTrail, projectId?: string) {
  if (
    !trail ||
    !items.length ||
    items[0].draftId !== trail.draftId ||
    (projectId !== undefined && projectId !== trail.projectId)
  )
    return
  // Older trails have no paper/page. Prefer the original row when it is
  // still a matching reference, then use the existing passage offset rule.
  const candidate = items[trail.index]
  const legacy = candidate?.passage
  if (
    !trail.current.citation &&
    legacy?.citation &&
    candidate.draftId === trail.draftId &&
    legacy.blockId === trail.current.blockId &&
    candidate.category === trail.current.category &&
    legacy.offset === trail.current.offset
  )
    return candidate
  for (const at of [trail.current, trail.next, trail.following]) {
    if (!at) continue
    const next = items.find((row) => {
      const pos = row.passage
      if (!pos || row.draftId !== trail.draftId || pos.blockId !== at.blockId || row.category !== at.category)
        return false
      if (at.citation)
        return pos.citation?.paperId === at.citation.paperId && pos.citation.page === at.citation.page
      return pos.offset >= at.offset
    })
    if (next) return next
  }
  const closest = items[Math.min(trail.index, items.length - 1)]
  if (closest?.draftId === trail.draftId) return closest
}
