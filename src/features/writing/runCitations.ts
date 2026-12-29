import type { Block, Draft, Project, Run } from '../../shared/model'
import { runEvidenceState } from '../assistant/runEvidence'
import { runIds, runKey } from './versionEvidence'
import { canCite, runImage } from './figureRules'

export type RunChoice = { id: string; state: string }
export type RunChanges = { add: RunChoice[]; remove: string[] }
export const noRunChanges = (): RunChanges => ({ add: [], remove: [] })
export const runChoice = (run: Run): RunChoice => ({ id: run.id, state: runEvidenceState(run) })

type Links = Pick<Block, 'runId' | 'runIds'>
type Resolution = { links: Links; issue?: never } | { issue: string; links?: never }

// Submitted and saved versions keep their own evidence. A draft restored from one
// may still pin an older result for a live run with the same identifier.
export function runVersionIssue(draft: Draft, run: Run) {
  const frozen = draft.frozenRuns?.find((item) => item.id === run.id)
  return frozen && runKey(frozen) !== runKey(run) ? '文稿保留了不同的实验版本，请先核对版本。' : ''
}

export function resolveRunLinks(
  project: Project,
  draft: Draft,
  block: Block | undefined,
  { add, remove }: RunChanges,
): Resolution {
  if (!canCite(block)) return { issue: '请选择已有正文的段落。' }
  if (block.metricSummary) return { issue: '指标汇总的实验由计算记录确定。' }
  const image = runImage(block)
  if (image && (!block.runId || remove.includes(block.runId))) return { issue: '不能移除图片所属的实验。' }
  const original = runIds(block)
  const next = new Set(original)
  for (const id of remove) if (!next.delete(id)) return { issue: '引用已变化，请重新选择。' }
  for (const { id, state } of add) {
    if (original.includes(id) || next.has(id)) return { issue: '本段已引用这条实验记录。' }
    const run = project.runs.find((r) => r.id === id)
    if (!run || !state || runEvidenceState(run) !== state) return { issue: '实验记录已变化，请重新选择。' }
    const issue = runVersionIssue(draft, run)
    if (issue) return { issue }
    next.add(id)
  }
  const links: Links = {}
  if (image && block.runId) {
    links.runId = block.runId
    next.delete(block.runId)
  }
  if (next.size === 1 && !links.runId) links.runId = [...next][0]
  else if (next.size) links.runIds = [...next]
  return { links }
}
