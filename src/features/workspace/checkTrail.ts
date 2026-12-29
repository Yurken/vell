import type { Project } from '../../shared/model'
import type { Hit } from './shared'

type Marker = { blockId: string; category: string; offset: number }
export type CheckTrail = {
  projectId: string
  draftId: string
  review?: Project['review']
  current: Marker
  next?: Marker
  index: number
}

function marker(row?: Hit): Marker | undefined {
  if (row?.passage)
    return { blockId: row.passage.blockId, category: row.category, offset: row.passage.offset }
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
  return { projectId: p.id, draftId: item.draftId, review, current, next: marker(items[index + 1]), index }
}

export function checkDestination(p: Project, trail: CheckTrail): Hit | undefined {
  if (p.id !== trail.projectId || !p.drafts.some((d) => d.id === trail.draftId)) return
  const common = { title: '', category: '校验', draftId: trail.draftId }
  if (!trail.review) return { ...common, tab: 'tools' }
  const entry = p.submissions.find((s) => s.id === trail.review?.submissionId)
  if (!entry || entry.draftId !== trail.draftId || p.submissions.some((s) => s.previousId === entry.id))
    return
  return { ...common, tab: 'submission', submissionField: 'review', review: trail.review }
}

// Match fresh findings by passage. A fixed item disappears, so prefer its original
// successor before falling back to the closest surviving position.
export function resumeCheck(items: Hit[], trail?: CheckTrail) {
  if (!trail || !items.length || items[0].draftId !== trail.draftId) return
  for (const at of [trail.current, trail.next]) {
    if (!at) continue
    const group = items.filter((row) => row.passage?.blockId === at.blockId && row.category === at.category)
    const next = group.find((row) => row.passage!.offset >= at.offset)
    if (next) return next
  }
  return items[Math.min(trail.index, items.length - 1)]
}
