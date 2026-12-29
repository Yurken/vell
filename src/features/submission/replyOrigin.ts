import type { AssistantMaterial, Project, ReplyAddress, ReplyTarget, Submission } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'

type Comment = Submission['comments'][number]
type Origin = NonNullable<AssistantMaterial['replyOrigin']>

// Carried comments stay anchored to the manuscript the reviewer actually saw.
export function reviewCopy(project: Project, entry: Submission, comment: Comment) {
  if (comment.originSubmissionId) {
    let current: Submission | undefined = entry
    const seen = new Set<string>()
    while (current && current.previousId && (current.round ?? 1) > 1 && !seen.has(current.id)) {
      seen.add(current.id)
      const previousId: string = current.previousId
      current = project.submissions.find((s) => s.id === previousId && s.draftId === entry.draftId)
      if (current?.id === comment.originSubmissionId) return current.snapshot
    }
    return
  }
  if (entry.snapshot) return entry.snapshot
  if ((entry.round ?? 1) > 1)
    return project.submissions.find((s) => s.id === entry.previousId && s.draftId === entry.draftId)?.snapshot
}

export function replyAddress(entry: Submission, comment: Comment): ReplyAddress {
  return { submissionId: entry.id, draftId: entry.draftId, round: entry.round ?? 1, commentId: comment.id }
}

export function replyContext(project: Project, entry: Submission, comment: Comment) {
  const draft = project.drafts.find((d) => d.id === entry.draftId)
  const live = draft?.blocks.find((b) => b.id === comment.blockId)
  const copy = reviewCopy(project, entry, comment)
  const original = copy?.blocks.find((b) => b.id === comment.blockId)
  const run = project.runs.find((r) => r.id === comment.runId)
  const result = run && hasResult(run) ? run : undefined
  const state = JSON.stringify([
    entry.venue,
    comment.text,
    comment.reply,
    comment.resolved,
    comment.blockId,
    live?.text,
    original?.text,
    comment.runId,
    run?.status,
    result?.name,
    result?.result,
  ])
  return { live, original, result, state }
}

// Keep the local change check separate from the model prompt. Never duplicate the original
// paragraph or private reply in the saved conversation. If unavailable, require manual review.
export async function replyKey(state: string) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state))
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}

export async function saveReplyTarget({ state, ...address }: Origin): Promise<ReplyTarget> {
  return { ...address, baseline: await replyKey(state) }
}
