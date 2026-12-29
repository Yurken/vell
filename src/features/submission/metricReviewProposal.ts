import type { Block, Project, Run } from '../../shared/model'
import { metricEdited, observationChanged } from '../experiments/metricEvidence'
import { validMetricBlock } from '../experiments/metricValidation'
import { reviewCopy } from './replyOrigin'
import { currentReview, type ReviewTarget } from './reviewSelection'
import { appendMetricReply, metricReplyText, type MetricReplyOptions } from './metricReply'
import { updateComment } from './shared'

export type MetricSelection = { target: ReviewTarget; blockId: string }
export type MetricVersion = 'live' | 'sent'
export type MetricChoice = MetricReplyOptions & { version: MetricVersion }

function basis(block: Block | undefined, runs: Map<string, Run>) {
  const report = block?.metricSummary
  if (!block || !report || !validMetricBlock(block)) return
  const included = report.rows.filter((row) => !row.reason)
  const observations = included.map((row) => {
    const run = runs.get(row.id)
    if (!run) return
    const { id, created, name, status, result, unit, sampleCount, seed, group } = run
    return {
      id,
      created,
      name,
      status,
      result,
      unit,
      sampleCount,
      seed,
      group,
      changed: observationChanged(report, row, run),
    }
  })
  const missing = observations.some((row) => !row)
  const changed = observations.some((row) => row?.changed)
  return {
    report,
    text: block.text,
    edited: metricEdited(report, block.text),
    changed,
    missing,
    observations,
  }
}

export function metricContext(p: Project, selection: MetricSelection) {
  const { target, blockId } = selection
  const active = currentReview(p, target)
  if (!active) return
  const { entry, comment } = active
  const draft = p.drafts.find((d) => d.id === entry.draftId)
  const index = draft?.blocks.findIndex((b) => b.id === blockId) ?? -1
  const block = draft?.blocks[index]
  if (!block || block.section || !block.text.trim()) return
  const copy = reviewCopy(p, entry, comment)
  const original = copy?.blocks.find((b) => b.id === blockId)
  const runs = new Map<string, Run>()
  const duplicates = new Set<string>()
  for (const r of p.runs) {
    if (runs.has(r.id)) duplicates.add(r.id)
    runs.set(r.id, r)
  }
  // Never treat an ambiguous local record as the unique source of a stored reading.
  if ([...(block.runIds ?? []), ...(original?.runIds ?? [])].some((id) => duplicates.has(id))) return
  const live = basis(block, runs)
  const sent = basis(original, runs)
  if (!live && !sent) return
  const differs = !!original && JSON.stringify(live?.report) !== JSON.stringify(sent?.report)
  return {
    live,
    sent,
    differs,
    comment,
    position: index + 1,
    currentText: block.text,
    sentText: original?.text,
    key: JSON.stringify([selection, index, copy?.id, block.text, original?.text, live, sent]),
  }
}

export type MetricContext = NonNullable<ReturnType<typeof metricContext>>

export function metricProposal(context: MetricContext, choice: MetricChoice) {
  const selected = context[choice.version]
  if (!selected) return
  const issues = [
    context.live?.edited && '正文数值或单位与汇总不一致',
    context.sent?.edited && '送审稿数值或单位与汇总不一致',
    context.differs && '送审稿与当前文稿的汇总依据不同',
    selected.changed && '纳入的实验记录已变化',
    selected.missing && '部分纳入的实验记录已移除',
  ].filter(Boolean)
  const text = metricReplyText(selected.report, choice)
  const reply = text ? appendMetricReply(context.comment.reply, text) : context.comment.reply
  const addition = reply.slice(context.comment.reply.length).trimStart()
  return {
    issues,
    reply,
    addition,
    text,
    selected,
    key: JSON.stringify([context.key, choice.version, choice.calculation, choice.samples, reply]),
  }
}

// Derive the reply again from the saved measurements. UI text is never a source of data.
export function confirmMetric(
  p: Project,
  selection: MetricSelection,
  choice: MetricChoice,
  key: string,
  approved = false,
) {
  const context = metricContext(p, selection)
  if (!context) return false
  const proposal = metricProposal(context, choice)
  if (!proposal?.addition || proposal.key !== key || (proposal.issues.length && !approved)) return false
  updateComment(context.comment, { blockId: selection.blockId, reply: proposal.reply })
  if (p.review?.filter === 'resolved') p.review.filter = 'all'
  return true
}
