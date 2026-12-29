import { hasResult } from '../experiments/comparisonData'
import type { Project, Submission, Block, Run } from '../../shared/model'

type Comment = Submission['comments'][number]
export function resolveReferences(p: Project, s: Submission, c: Comment) {
  return {
    block: c.blockId
      ? p.drafts.find((d) => d.id === s.draftId)?.blocks.find((b) => b.id === c.blockId)
      : undefined,
    run: c.runId ? p.runs.find((r) => r.id === c.runId) : undefined,
  }
}

function paragraph(b?: Block) {
  if (!b) return
  // Empty extraSources and old blocks without the field are equivalent.
  const signature: unknown[] = [b.text, b.section, b.figure, b.source, b.runId, b.runIds]
  if (b.image) signature.push(b.image.id)
  if (b.extraSources?.length) signature.push(b.extraSources)
  return JSON.stringify(signature)
}

function observations(r?: Run) {
  return (
    r &&
    JSON.stringify([
      r.name,
      r.result,
      r.status,
      r.config,
      r.unit,
      r.sampleCount,
      r.seed,
      r.group,
      r.interpretation,
      r.reported,
      r.revision,
      r.dataVersion,
      r.codeSnapshotId,
      r.attachments?.map((a) => a.id),
    ])
  )
}

export function captureEvidence(p: Project, s: Submission, c: Comment) {
  const { block, run } = resolveReferences(p, s, c)
  return { paragraph: block?.text, run: run ? { name: run.name, result: run.result } : undefined }
}

export function canResolve(p: Project, s: Submission, c: Comment) {
  const { block, run } = resolveReferences(p, s, c)
  return !!c.reply.trim() && (!c.blockId || !!block?.text.trim()) && (!c.runId || (!!run && hasResult(run)))
}

// Detect changes in the same transaction as the edit. A later revision must never reopen an archived round.
export function refreshReviews(previous: Project, next: Project) {
  if (!next.submissions.length) return
  const locked = new Set(next.submissions.map((s) => s.previousId))
  for (const s of next.submissions) {
    if (locked.has(s.id)) continue
    const old = previous.submissions.find((before) => before.id === s.id)
    if (!old) continue
    for (const c of s.comments) {
      if (!c.resolved || (!c.blockId && !c.runId)) continue
      const original = old.comments.find((item) => item.id === c.id)
      if (!original?.resolved) continue
      const before = resolveReferences(previous, old, original)
      const after = resolveReferences(next, s, c)
      if (before.block === after.block && before.run === after.run) continue
      const blockChanged =
        paragraph(before.block) !== paragraph(after.block) ||
        JSON.stringify(before.block?.web) !== JSON.stringify(after.block?.web)
      const runChanged = observations(before.run) !== observations(after.run)
      if (!blockChanged && !runChanged) continue
      c.resolved = false
      c.recheck =
        blockChanged && runChanged
          ? '关联段落与实验均有变化'
          : blockChanged
            ? '关联段落已变更'
            : '关联实验已变更'
      c.reviewed = captureEvidence(previous, old, original)
      if (
        next.review?.submissionId === s.id &&
        next.review.commentId === c.id &&
        next.review.filter === 'resolved'
      )
        next.review.filter = 'all'
    }
  }
}

export function archiveReviewEvidence(project: Project, s: Submission) {
  for (const c of s.comments) {
    if (c.blockId || c.runId) c.reviewed = captureEvidence(project, s, c)
  }
}

export function responseLetter(entry: Submission, paragraphs: boolean, project: Project) {
  const locked = project.submissions.some((s) => s.previousId === entry.id)
  const rows = entry.comments.flatMap((c, index) => {
    if (!c.resolved || !c.reply.trim()) return []
    const text = locked ? c.reviewed?.paragraph : resolveReferences(project, entry, c).block?.text
    return [
      '## 意见 ' + (index + 1),
      c.text.trim(),
      '### 回复',
      c.reply.trim(),
      ...(paragraphs && text ? ['### 修订段落', text] : []),
    ]
  })
  if (!rows.length) return ''
  return ['# ' + entry.venue + ' · 第 ' + (entry.round ?? 1) + ' 轮审稿回复', ...rows].join('\n\n') + '\n'
}
