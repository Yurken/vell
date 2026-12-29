import type { Project, Run } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { replyContext } from './replyOrigin'
import { locateReply } from './replyTarget'
import { appendConditions, conditionsFor, type ConditionKey } from './reviewConditions'
import { appendResult, updateComment, type Comment } from './shared'
import { restoreReview, supplementStatus } from './supplementTask'
import { trackKey, trackRuns, trackedRuns } from './supplementTrack'
export { beginSupplement, returnToReview, supplementStatus } from './supplementTask'

export function canSupplement(comment: Comment, run: Run) {
  return hasResult(run) && (comment.runId !== run.id || appendResult(comment.reply, run) !== comment.reply)
}

export function supplementResults(p: Project): Run[] {
  const status = supplementStatus(p)
  if (!status?.target || status.blocked) return []
  const { comment } = status.target
  return (trackedRuns(p) ?? p.runs).filter((run) => canSupplement(comment, run))
}

// Replacing the tracked plan invalidates a previous result choice. Verify the selection
// the user saw before clearing it. Reopening the same plan preserves its selection.
export function setSupplementTrack(
  p: Project,
  taskId: string,
  planRunId: string,
  previousPlanRunId: string | undefined,
  previousCandidateId: string | undefined,
) {
  const status = supplementStatus(p)
  if (!status?.target || status.blocked) return false
  const { task } = status
  if (task.id !== taskId || task.planRunId !== previousPlanRunId || task.candidateId !== previousCandidateId)
    return false
  if (planRunId && !trackRuns(p, planRunId).length) return false
  const next = planRunId || undefined
  if (task.planRunId === next) return true
  if (next) task.planRunId = next
  else delete task.planRunId
  delete task.candidateId
  return true
}

export function suggestSupplement(p: Project, taskId: string | undefined, runId: string) {
  const task = p.supplement
  if (!taskId || task?.id !== taskId || task.candidateId || !runId) return false
  return selectSupplement(p, taskId, runId)
}

export function selectSupplement(p: Project, taskId: string, runId: string) {
  const status = supplementStatus(p)
  if (!status?.target || status.task.id !== taskId || status.blocked) return false
  const run = p.runs.find((r) => r.id === runId)
  if (runId && (!run || !canSupplement(status.target.comment, run) || trackKey(p, runId) === undefined))
    return false
  status.task.candidateId = runId || undefined
  return true
}

export function previewSupplement(p: Project, selection: ConditionKey[] = []) {
  const status = supplementStatus(p)
  if (!status?.target || status.blocked || !status.current) return
  const { task, target, current, changed } = status
  const { entry, comment, number } = target
  const run = p.runs.find((r) => r.id === task.candidateId)
  if (!run || !canSupplement(comment, run)) return
  const ancestry = trackKey(p, run.id)
  if (ancestry === undefined) return
  const rows = conditionsFor(run, comment.text).filter((row) => appendConditions('', run.name, [row]))
  const chosen = rows.filter((row) => selection.includes(row.key))
  if (chosen.length !== selection.length) return
  const selected = chosen.map((row) => row.key)
  const result = appendResult(comment.reply, run)
  const reply = chosen.length
    ? appendConditions(
        result,
        run.name,
        chosen,
        comment.runId !== run.id && current.name?.trim() === run.name.trim(),
      )
    : result
  const { state } = replyContext(p, entry, comment)
  return {
    // Recheck every visible option, not just the ones already selected. The
    // selection belongs to this preview only and never goes into the task.
    key: JSON.stringify([
      p.id,
      task,
      ancestry,
      state,
      number,
      run.created,
      run.name,
      run.status,
      run.result,
      rows,
      selected,
    ]),
    rows,
    selected,
    current,
    number,
    round: task.round,
    changed,
    replacing: !!comment.runId && comment.runId !== run.id,
    runId: run.id,
    name: run.name,
    result: run.result.trim(),
    reply,
  }
}

export type SupplementPreview = NonNullable<ReturnType<typeof previewSupplement>>

export function confirmSupplement(
  p: Project,
  key: string,
  reviewedChanges = false,
  selected: ConditionKey[] = [],
) {
  const preview = previewSupplement(p, selected)
  const task = p.supplement
  if (!task || !preview || key !== preview.key || (preview.changed && !reviewedChanges)) return false
  const target = locateReply(p, task)
  if (!target) return false
  updateComment(target.comment, { runId: preview.runId, reply: preview.reply })
  restoreReview(p, task, target.comment)
  delete p.supplement
  return true
}
