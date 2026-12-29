import { hasResult } from '../experiments/comparisonData'
import type { Project, Submission, Block, Run } from '../../shared/model'
import { freezeMetric, metricChanges } from './reviewMetrics'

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
  if (b.embedded) signature.push('embedded')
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
  const metricSummary = freezeMetric(block)
  return {
    paragraph: block?.text,
    run: run ? { name: run.name, result: run.result } : undefined,
    ...(metricSummary && { metricSummary }),
  }
}

export function canResolve(p: Project, s: Submission, c: Comment) {
  const { block, run } = resolveReferences(p, s, c)
  return !!c.reply.trim() && (!c.blockId || !!block?.text.trim()) && (!c.runId || (!!run && hasResult(run)))
}

// Detect changes in the same transaction as the edit. A later revision must never reopen an archived round.
export function refreshReviews(previous: Project, next: Project) {
  if (!next.submissions.length) return
  const locked = new Set(next.submissions.map((s) => s.previousId))
  const checkMetric = metricChanges(previous.runs, next.runs)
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
      const metric = checkMetric(before.block, after.block)
      if (!metric && before.block === after.block && before.run === after.run) continue
      const blockChanged =
        paragraph(before.block) !== paragraph(after.block) ||
        JSON.stringify(before.block?.web) !== JSON.stringify(after.block?.web)
      const runChanged = observations(before.run) !== observations(after.run)
      if (!metric && !blockChanged && !runChanged) continue
      c.resolved = false
      if ((blockChanged || metric === 'summary') && (runChanged || metric === 'measurement'))
        c.recheck = '关联段落与实验均有变化'
      else if (metric === 'summary') c.recheck = '关联段落的指标汇总已变更'
      else if (metric === 'measurement') c.recheck = '汇总纳入的实验已变更'
      else c.recheck = blockChanged ? '关联段落已变更' : '关联实验已变更'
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

export type ResponseContent = {
  title: string
  sections: { kind: 'opinion' | 'label' | 'body'; text: string }[]
}

// Both renderers receive only the approved text. Keep missing items and local IDs outside the document.
export function responsePreview(entry: Submission, paragraphs: boolean, project: Project) {
  const locked = project.submissions.some((s) => s.previousId === entry.id)
  const round = entry.round ?? 1
  const content: ResponseContent = { title: entry.venue + ' · 第 ' + round + ' 轮审稿回复', sections: [] }
  const pending: { id: string; number: number; text: string; reason: string }[] = []
  const missing: number[] = []
  for (const [index, c] of entry.comments.entries()) {
    const number = index + 1
    if (!c.resolved || !c.reply.trim()) {
      const reason = c.recheck ? '需重新核对' : c.reply.trim() ? '待确认' : '未回复'
      pending.push({ id: c.id, number, text: c.text, reason })
      continue
    }
    content.sections.push(
      { kind: 'opinion', text: '意见 ' + number },
      { kind: 'body', text: c.text.trim() },
      { kind: 'label', text: '回复' },
      { kind: 'body', text: c.reply.trim() },
    )
    if (paragraphs && c.blockId) {
      const text = locked ? c.reviewed?.paragraph : resolveReferences(project, entry, c).block?.text
      if (text?.trim()) content.sections.push({ kind: 'label', text: '修订段落' }, { kind: 'body', text })
      else missing.push(number)
    }
  }
  const key = JSON.stringify([
    project.id,
    entry.id,
    entry.draftId,
    locked,
    paragraphs,
    content,
    pending,
    missing,
    entry.comments.map((c) => c.id),
  ])
  const ready = entry.comments.length - pending.length
  const venue =
    entry.venue
      .trim()
      .slice(0, 38)
      .replace(/[\uD800-\uDBFF]$/, '') || 'Vell'
  const name = venue + '-第' + round + '轮-回复' + (pending.length ? '-部分' : '')
  return { content, key, locked, pending, ready, round, missing, name }
}

export function responseText(content: ResponseContent, markdown = true) {
  if (!content.sections.length) return ''
  const lines = [(markdown ? '# ' : '') + content.title]
  for (const { kind, text } of content.sections) {
    const prefix = kind === 'opinion' ? '## ' : kind === 'label' ? '### ' : ''
    lines.push((markdown ? prefix : '') + text)
  }
  return lines.join('\n\n') + '\n'
}

export function responseLetter(entry: Submission, paragraphs: boolean, project: Project) {
  return responseText(responsePreview(entry, paragraphs, project).content)
}
