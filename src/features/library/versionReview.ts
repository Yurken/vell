import { blockSources, uid, type Project, type Source } from '../../shared/model'
import { replaceCitations } from '../writing/citationEdit'
import { linked } from './merge'
import { sourceKey, type ReviewAction } from './versionImpact'
import { matchVersion, type ReadVersion } from './versionMatch'

export type VersionPair = { projectId: string; from: string; to: string }
export type ReviewRequest = {
  pair: VersionPair
  origin: Source
  candidate: Source
  action: ReviewAction
}
export type Approval = { request: ReviewRequest; baseline: string }

function overlap(s: Source, next: Source) {
  if (s.paperId !== next.paperId || s.page !== next.page) return false
  if (s.start !== undefined && s.end !== undefined && next.start !== undefined && next.end !== undefined)
    return s.start < next.end && next.start < s.end
  return s.quote.trim().replace(/\s+/gu, ' ') === next.quote
}

function verify(p: Project, { pair, origin, candidate, action }: ReviewRequest) {
  const { from, to } = pair
  const old = p.papers.find((f) => f.id === from),
    next = p.papers.find((f) => f.id === to)
  const changed = '版本关联已变化，请重新核对'
  if (
    p.id !== pair.projectId ||
    from === to ||
    !old ||
    !next ||
    !linked(p, from, to) ||
    origin.paperId !== from ||
    candidate.paperId !== to
  )
    return changed
  if ('annotationId' in action) {
    const mark = old.annotations?.find((a) => a.id === action.annotationId)
    if (!mark || sourceKey(mark.source) !== sourceKey(origin)) return '旧版标注已变更'
    if (mark.kind === 'rectangle' || mark.kind === 'ellipse') return '形状标注需要重新定位'
    if (next.annotations?.some((a) => overlap(a.source, candidate))) return '新版此处已有标注'
    return {
      baseline: JSON.stringify(mark),
      apply: () => {
        ;(next.annotations ??= []).push({
          ...structuredClone(mark),
          id: uid(),
          source: structuredClone(candidate),
        })
        return true
      },
    }
  }
  const d = p.drafts.find((d) => d.id === action.draftId)
  const b = d?.blocks.find((b) => b.id === action.blockId)
  if (
    !d ||
    d.id !== p.draftId ||
    !b ||
    b.section ||
    !b.text.trim() ||
    !blockSources(b).some((s) => sourceKey(s) === sourceKey(origin))
  )
    return '当前稿或原有引用已变更'
  if (blockSources(b).some((s) => overlap(s, candidate))) return '本段已引用新版此处'
  return {
    baseline: JSON.stringify([d.title, b]),
    apply: () => {
      const cursor = d.cursor
      const result = replaceCitations(p, d, b, [...(b.extraSources ?? []), candidate])
      if (cursor) d.cursor = cursor
      else delete d.cursor
      return result
    },
  }
}

export function prepareReview(p: Project, request: ReviewRequest): Approval | string {
  const check = verify(p, request)
  return typeof check === 'string' ? check : { request: structuredClone(request), baseline: check.baseline }
}

// Re-resolve both the exact phrase and the live target within the project edit.
// Never apply an old proposal to new text, a different draft, or another project.
export function confirmReview(p: Project, approval: Approval, data: ReadVersion) {
  const { request, baseline } = approval
  const check = verify(p, request)
  if (typeof check === 'string') return check
  const match = matchVersion(data, request.origin, request.pair.to)
  if (
    check.baseline !== baseline ||
    !match.candidate ||
    sourceKey(match.candidate) !== sourceKey(request.candidate)
  )
    return '内容已变化，请重新核对'
  return check.apply() ? '' : '未能添加，请重新核对'
}
