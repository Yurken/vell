import type { Project } from '../../shared/model'
import { appendConditions, type ConditionKey } from './reviewConditions'
import { recordForRun, type RecordItem } from './reviewEvidence'
import { currentReview, type ReviewTarget } from './reviewSelection'
import { updateComment } from './shared'

export type ConditionSelection = {
  target: ReviewTarget
  run: RecordItem
  paragraph?: RecordItem
}

export function conditionReply(reply: string, run: RecordItem, keys: ConditionKey[]) {
  if (run.kind !== '实验' || !run.available || !keys.length) return reply
  const selected = run.conditions?.filter((item) => keys.includes(item.key)) ?? []
  if (selected.length !== keys.length) return reply
  return appendConditions(reply, run.title, selected, !run.linked && !!run.displayTitle)
}

// Validate everything before touching either link. An unchanged reply never replaces a linked run.
export function confirmConditions(p: Project, selection: ConditionSelection, keys: ConditionKey[]) {
  const { target, run, paragraph } = selection
  const active = currentReview(p, target)
  if (!active) return false
  const { entry, comment, review } = active
  const source = p.runs.find((item) => item.id === run.id)
  if (!source) return false
  const current = recordForRun(p, source, comment)
  if (JSON.stringify(current) !== JSON.stringify(run)) return false
  const reply = conditionReply(comment.reply, current, keys)
  if (reply === comment.reply) return false
  if (paragraph) {
    const draft = p.drafts.find((d) => d.id === entry.draftId)
    const block = draft?.blocks.find((b) => b.id === paragraph.id)
    if (
      paragraph.kind !== '段落' ||
      !block ||
      block.section ||
      !block.text.trim() ||
      block.text !== paragraph.text
    )
      return false
  }
  updateComment(comment, { runId: current.id, reply, ...(paragraph && { blockId: paragraph.id }) })
  if (review.filter === 'resolved') review.filter = 'all'
  return true
}
